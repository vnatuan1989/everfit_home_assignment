# Everfit Workout Logging API — System Design Document (SDD)

**Document:** System Design Document  
**Version:** 1.0  
**Status:** Approved  
**Last Updated:** 2026-12-21  

---

## 1. Architectural Style & Tech Stack

### 1.1. Modular Monolith
The system is designed as a **Modular Monolith** built with NestJS, TypeScript, PostgreSQL, and Prisma.

**Why Modular Monolith over Microservices:**
- Core workflows (`WorkoutLogging`, `PersonalRecords`, `Idempotency`) require strong consistency within a single ACID database transaction.
- Independent service scaling is unnecessary at this scope; microservices would introduce distributed-transaction complexity and operational overhead without proportional benefit.
- Clear internal module boundaries keep the codebase maintainable and allow future service extraction if scale demands it.

### 1.2. Technology Stack

| Layer | Technology | Rationale |
|---|---|---|
| Runtime & Framework | Node.js + NestJS + TypeScript | Enforced modular structure, strong Dependency Injection, high testability |
| Database | PostgreSQL | Strong ACID guarantees, exact `NUMERIC` arithmetic, composite FKs, partial indexes, and `pg_trgm` GIN indexing |
| ORM | Prisma | Type-safe queries, structured migrations, and raw SQL support for custom constraints and atomic upserts |
| Validation | `class-validator` / `class-transformer` | Declarative, strict validation at HTTP boundaries |
| API Docs | Swagger / OpenAPI | Auto-generated, interactive API documentation |
| Logging | Pino | High-throughput structured JSON logging with `requestId` correlation |
| Testing | Jest + Supertest | Unit testing for domain logic and end-to-end integration testing against PostgreSQL |
| Local Infra | Docker Compose | Reproducible local setup via `docker compose up` |

---

## 2. High-Level Component Architecture

```mermaid
flowchart TB
    Client["Client / Coach App"] --> API["NestJS HTTP Layer\n(ValidationPipe, RateLimit, ExceptionFilter, Pino)"]

    subgraph Monolith["Everfit Workout Logging Modular Monolith"]
        Catalog["ExerciseCatalogModule\n(Catalog Lookup, Muscle Mapping)"]
        Logging["WorkoutLoggingModule\n(Bulk Create, Soft Delete, Idempotency)"]
        History["WorkoutHistoryModule\n(Filters, Cursor Pagination)"]
        PR["PersonalRecordsModule\n(Metrics Engine, Snapshot, Rebuild, Compare)"]
        Units["UnitConversionModule\n(Unit Registry & Strategy Pattern)"]
        Anomaly["AnomalyDetectionModule\n(Rule-based Flagging)"]
    end

    API --> Catalog
    API --> Logging
    API --> History
    API --> PR

    Logging --> Catalog
    Logging --> Units
    Logging --> PR
    Logging --> Anomaly
    History --> Units
    PR --> Units

    Catalog --> DB[("PostgreSQL\n(Prisma + Custom Constraints & GIN/B-Tree Indexes)")]
    Logging --> DB
    History --> DB
    PR --> DB
    Anomaly --> DB
```

---

## 3. Extensibility Design

### 3.1. Unit Conversion Registry (Strategy Pattern)
To ensure adding a new unit (e.g., `stone`) requires minimal code changes:
- **Database layer:** Store `original_weight NUMERIC(12,4)`, `original_unit VARCHAR(20)` (not locked to a PostgreSQL `ENUM`/`CHECK`), and `weight_kg NUMERIC(12,4)`. All PR calculations exclusively use `weight_kg`.
- **Application layer:** Use a `UnitConversionRegistry` mapping unit codes to `WeightUnitStrategy` implementations:
  ```ts
  export interface WeightUnitStrategy {
    readonly code: string; // 'kg' | 'lb' | 'stone'
    toKg(value: Decimal): Decimal;
    fromKg(kgValue: Decimal): Decimal;
  }
  ```
- All conversions use `Decimal` arithmetic to avoid JavaScript floating-point precision drift.
- **Adding `stone`:** Register one new strategy ($1\text{ stone} = 6.35029318\text{ kg}$) in `UnitConversionRegistry`. No database migration, no PR Engine changes, and no History service changes are required.

### 3.2. Configurable Exercise $\rightarrow$ Muscle Group Mapping
- Muscle groups and exercise mappings are never hardcoded in business logic.
- All relationships live in `muscle_groups` and `exercise_muscle_groups` with `role` (`PRIMARY` / `SECONDARY`).
- Muscle-group filtering dynamically joins against `exercise_muscle_groups`, immediately reflecting catalog updates.

---

## 4. Timezone Strategy & Trade-offs

- **Storage:** All timestamps are stored as PostgreSQL `TIMESTAMPTZ` in **UTC**.
- **Event Time vs. Ingestion Time:** `workout_date` captures when the user actually performed the workout; `created_at` captures when the server persisted it (supporting retroactive logging and offline sync).
- **Input/Output:** APIs accept and return **ISO-8601** timestamps. When date-only strings (e.g., `2026-12-21`) are supplied for `fromDate`/`toDate` filters, they are normalized to UTC boundaries (`00:00:00Z` to `23:59:59.999Z`).
- **Trade-offs:**
  - *Pros:* Eliminates Daylight Saving Time (DST) ambiguity, ensures globally consistent cursor pagination ordering, and keeps coach/client views aligned across timezones.
  - *Cons:* Clients filtering by local calendar days or months (e.g., UTC+7) must pass ISO-8601 boundaries with explicit offsets to avoid midnight-boundary shifts.

---

## 5. Core Transaction, Concurrency & Idempotency Flows

### 5.1. Bulk Workout Logging + Idempotency + Concurrent-Safe PR Update
All steps execute within a **single PostgreSQL Transaction**:
1. **Validate & Hash:** Validate the request DTO at the HTTP boundary and compute the SHA-256 `request_hash` of the canonical payload.
2. **Idempotency Gate (when `Idempotency-Key` is provided):**
   - Execute `INSERT INTO idempotency_keys (...) ON CONFLICT (user_id, idempotency_key) DO NOTHING`.
   - PostgreSQL's unique index serializes concurrent requests sharing the same key:
     - Insert succeeds $\rightarrow$ proceed to step 3.
     - Conflict occurs $\rightarrow$ read the committed record: if `request_hash` matches, return the stored `response_body`; otherwise throw `409 Conflict`.
3. **Catalog & Domain Validation:** Batch-fetch referenced active exercises from `exercises`, enforce `WEIGHTED` ($> 0$) vs. `BODYWEIGHT` ($= 0$) rules, and compute `weight_kg`.
4. **Persist Workout:** Insert `workout_sessions` $\rightarrow$ `workout_exercises` $\rightarrow$ `workout_sets`.
5. **Concurrent-Safe PR Update:**
   - Compute candidate PR metrics for the new session grouped by `(exercise_id, metric_type)`.
   - Sort `(exercise_id, metric_type)` keys deterministically to prevent deadlocks when concurrent transactions touch overlapping exercises.
   - Execute an **atomic conditional `UPSERT`** on `personal_records` (`ON CONFLICT (user_id, exercise_id, metric_type) DO UPDATE ... WHERE` new value is strictly better, or tied with an earlier `achieved_at`) with `RETURNING` to detect whether a new PR was achieved.
   - If a new PR was set $\rightarrow$ append a record to `personal_record_history`.
6. **Anomaly Flagging:** Run lightweight rule-based checks (weight spike, excessive sets/reps, high-frequency logging) and insert `workout_anomalies` (`status = 'OPEN'`) when triggered without failing the transaction.
7. **Finalize Idempotency & Commit:** Update `idempotency_keys` with `response_status`, `response_body`, `resource_id`, `status = 'COMPLETED'`, and `COMMIT`.

### 5.2. Soft Delete Workout & PR Recalculation
Executed within a **single PostgreSQL Transaction**:
1. Verify `workout_sessions` exists and `deleted_at IS NULL`.
2. Update `workout_sessions` with `deleted_at = NOW()`, `deleted_by`, and `deletion_reason`.
3. Mark all `personal_record_history` rows where `source_session_id = $sessionId` with `invalidated_at = NOW()` and `invalidation_reason`.
4. Lock affected snapshot rows (`SELECT ... FROM personal_records WHERE source_session_id = $sessionId FOR UPDATE`).
5. For each affected `(user_id, exercise_id, metric_type)`:
   - Query the next best valid candidate from active sessions (`deleted_at IS NULL`) using deterministic tie-breaking (`value DESC, workout_date ASC, source_id ASC`).
   - If found $\rightarrow$ update `personal_records` with the new best snapshot (`is_active = TRUE`).
   - If none remain $\rightarrow$ set `is_active = FALSE`, `invalidated_at = NOW()`, and `invalidation_reason`.
6. `COMMIT`.

---

## 6. Personal Records & Time-Range Comparison Design

- **All-Time PR Snapshot (`GET /users/:userId/personal-records`):** Direct indexed lookup on `personal_records` via `UNIQUE (user_id, exercise_id, metric_type)` ($O(1)$), avoiding full-history scans.
- **Time-Range Comparison (Period-Best):**
  - Evaluates the best performance achieved within `periodA` and `periodB` (e.g., this month vs. last month) across active sessions in each window.
  - Returns each period's best value, achievement date, and `sourceSessionId`, along with `delta`, `deltaPercent`, and `isAllTimePR`, enabling coaches to track both improvements and regressions.

---

## 7. Security, Reliability & Scale Trade-offs

### 7.1. Abuse Protection
- **Rate Limiting:** NestJS Throttler scoped by IP / `userId`.
- **Payload & Collection Limits:** Enforce maximum request body size, maximum exercises per session (e.g., 50), and maximum sets per exercise (e.g., 50).
- **Anomaly Detection:** Non-blocking flagging in `workout_anomalies` for manual review, avoiding false-positive lockouts.

### 7.2. Scale Roadmap (Beyond Assignment)
- **Current Scale (50K–500K rows/user):** A single PostgreSQL instance with partial B-Tree indexes, `pg_trgm` GIN indexes, and PR snapshot tables delivers low-latency reads and writes without Redis overhead.
- **At Multi-Million-User Scale:**
  1. **Table Partitioning:** Partition `workout_sessions` and `workout_sets` by `user_id` hash or time range.
  2. **Read Replicas:** Offload Workout History and Time-Range Analytics queries to PostgreSQL Read Replicas.
  3. **Async Pipeline:** Move Anomaly Detection and heavy analytics to an Outbox Pattern + Message Queue (RabbitMQ/Kafka) to minimize write latency on `POST /workouts`.
  4. **Caching:** Cache the read-heavy, rarely-mutated Exercise Catalog in Redis or an in-memory TTL cache.