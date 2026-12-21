# Everfit Workout Logging API — Requirements Specification

**Document:** Software Requirements Specification (SRS)  
**Version:** 1.0  
**Status:** Approved  
**Last Updated:** 2026-12-21  

---

## 1. Project Overview & Scope

### 1.1. Objective
Build a production-minded **Everfit Workout Logging API** that enables coaches and clients to log workout sessions, query large-scale workout histories, and track Personal Records (PRs) over time with strong data integrity and extensibility.

### 1.2. In Scope (v1.0)
- **Controlled Exercise Catalog:** Predefined, system-managed exercise catalog and database-driven muscle-group mappings (not hardcoded in business logic).
- **Bulk Workout Session Logging:** Log a workout session containing multiple exercises and sets within a single atomic transaction; automatically normalize weights to kilograms (`kg`) while preserving original values and units.
- **Workout History & Filtering:** Retrieve workout history for a `userId` with filtering by exercise name (partial match supported), date range, and muscle group; support on-demand unit conversion in responses and deterministic **Cursor Pagination**.
- **Personal Records (PRs):** Maintain current PR snapshots and append-only PR achievement history for both `WEIGHTED` and `BODYWEIGHT` exercises; support time-range PR comparisons.
- **Soft Delete & Data Integrity:** Soft-delete workout sessions while invalidating affected PR history entries and deterministically recomputing current PR snapshots.
- **Reliability & Protection:** `Idempotency-Key` support, concurrent-write safety, strict boundary validation, rate limiting, payload/collection-size limits, and basic anomaly flagging.

### 1.3. Out of Scope (v1.0)
- Authentication and Authorization (`userId` is passed as an API parameter; no `users` table is created).
- Arbitrary client-created custom exercise names outside the controlled catalog.
- Coach/Client management and workout-plan authoring or scheduling.
- AI computer-vision exercise recognition, video verification, and ML-based fraud detection.
- Microservices deployment.

---

## 2. Functional Requirements

| ID | Feature | Detailed Requirements |
|---|---|---|
| **FR-01** | **Controlled Exercise Catalog** | Manage `exercises`, `muscle_groups`, and `exercise_muscle_groups` (`PRIMARY` / `SECONDARY`). Each exercise is classified as `WEIGHTED` or `BODYWEIGHT`, with at most one `PRIMARY` muscle group and zero or more `SECONDARY` muscle groups. Exercises referenced by workout history must not be hard-deleted or have their `exercise_type` modified; they are deactivated via `is_active = false`. |
| **FR-02** | **Workout Logging & Bulk Write** | Create a workout session for a `userId` at `workoutDate`, containing $1 \dots N$ exercises and $1 \dots M$ sets per exercise (`reps`, `weight`, `unit`). Support `kg` and `lb` out of the box, with minimal code changes required to add new units (e.g., `stone`). Persist `original_weight`, `original_unit`, and normalized `weight_kg` together. Store `exercise_name_snapshot` and `exercise_type_snapshot` at logging time. Execute the entire bulk write in a single atomic database transaction. Allow the same exercise to appear multiple times within a session (ordered by `position`). |
| **FR-03** | **Workout History & Filtering** | List active (`deleted_at IS NULL`) workout sessions for a `userId`. Support filtering by `exerciseName` (case-insensitive partial match), `fromDate`/`toDate`, and `muscleGroup` (code/ID). Support a `unit` query parameter to convert returned weights. Paginate using **Cursor Pagination** ordered deterministically by `(workout_date DESC, id DESC)`. Return HTTP `200 OK` with an empty list and an informative message when no data matches the date range or filters. |
| **FR-04** | **Personal Records (PRs)** | Maintain `personal_records` (current snapshot) and `personal_record_history` (append-only milestones).<br>• **WEIGHTED:** `MAX_WEIGHT` ($\max(\text{weight\_kg})$), `MAX_SET_VOLUME` ($\max(\text{reps} \times \text{weight\_kg})$), `ESTIMATED_1RM` via Epley formula: $\text{weight\_kg} \times (1 + \frac{\text{reps}}{30})$.<br>• **BODYWEIGHT:** `MAX_REPS` (highest reps in a single set), `MAX_SESSION_REPS` (total reps for the exercise across the session).<br>• **Tie-breaking:** Prefer the earliest achievement (`workout_date ASC`), with source record `UUID` as the final deterministic tie-breaker.<br>• **Time-range Comparison:** Compare performance across two periods (e.g., this month vs. last month) using **Period-Best** semantics, returning each period's best value, achievement date, `delta`, and `deltaPercent`. |
| **FR-05** | **Soft Delete & PR Integrity** | Soft-delete workout sessions via `deleted_at`, `deleted_by`, and `deletion_reason` without physically deleting child exercises or sets. Within the same transaction: mark affected `personal_record_history` records with `invalidated_at` and recompute `personal_records` snapshots from remaining valid sessions (if none remain, set `is_active = false`). |
| **FR-06** | **Idempotency & Concurrency** | Support `Idempotency-Key` header on workout creation. Same `(user_id, idempotency_key)` + same `request_hash` $\rightarrow$ return the stored response; different `request_hash` $\rightarrow$ HTTP `409 Conflict`. Concurrent writes for the same user and exercise must preserve PR snapshot consistency without lost updates. |
| **FR-07** | **Anomaly Flagging** | Detect and record suspicious patterns (e.g., sudden weight spikes, excessive sets/reps, abnormally high logging frequency) in `workout_anomalies` (`status = 'OPEN'`) for review without indiscriminately blocking legitimate users. |

---

## 3. Business Validation Rules & Edge Cases

| Scenario | Handling Rule | HTTP Status |
|---|---|---|
| Unsupported weight unit (e.g., `oz`, `abc`) | Reject at boundary validation and return supported units | `400 Bad Request` |
| Missing required fields, null/invalid ISO-8601 `date`, `reps <= 0`, `weight < 0`, empty `sets` or `exercises` | Reject entire request; leave no partial data | `400 Bad Request` |
| `WEIGHTED` exercise with `weight = 0`, or `BODYWEIGHT` exercise with `weight > 0` (v1) | Reject at domain validation with a clear message | `422 Unprocessable Entity` |
| Unknown or inactive (`is_active = false`) catalog exercise | Reject at domain validation | `422 Unprocessable Entity` |
| Date range or filters with no matching workouts or PRs | Return `data: []` / `records: null` with a descriptive `message` | `200 OK` |
| Reused `Idempotency-Key` with a different payload (`request_hash` mismatch) | Reject as conflict | `409 Conflict` |
| Request exceeds maximum exercises/sets per payload | Reject at validation/guard layer for abuse protection | `400` / `413` |
| Request rate exceeds configured threshold | Trigger rate limiter | `429 Too Many Requests` |

---

## 4. Non-Functional Requirements

- **Performance & Scalability:** Maintain responsive query performance with **$\ge 50{,}000$ workout entries per user**, verified via PostgreSQL `EXPLAIN (ANALYZE, BUFFERS)` in Phase 6.
- **Extensibility:**
  - Adding a new weight unit (e.g., `stone`) requires registering a single unit strategy in the application layer—**no database migration** and no changes to the PR Engine.
  - Exercise-to-muscle-group mappings are entirely data-driven in PostgreSQL.
- **Timezone Strategy:** Store all timestamps in **UTC (`TIMESTAMPTZ`)**; normalize ISO-8601 inputs with offsets to UTC; separate `workout_date` (actual workout time) from `created_at` (ingestion time).
- **Production Readiness:** Single-command startup via `docker compose up`, structured JSON logging (Pino with `requestId`), global exception handling, health-check endpoint, and Swagger/OpenAPI documentation.

---

## 5. Time Estimation

| Workstream | Estimate |
|---|---|
| Requirement analysis and system design | 4 hours |
| Project setup and database implementation | 5 hours |
| Core API development (workout logging and history) | 6 hours |
| Personal Records calculation and aggregation | 4 hours |
| Testing, edge cases, and performance optimization | 6 hours |
| Documentation and final review | 3–5 hours |
| **Total** | **28–30 hours** |

**Expected delivery:** 7–9 calendar days from the start date (3–4 hours per day).