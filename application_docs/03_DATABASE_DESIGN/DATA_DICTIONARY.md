# Everfit Workout Logging API — Data Dictionary

**Document:** Data Dictionary  
**Version:** 1.0  
**Status:** Approved  
**Last Updated:** 2026-12-21  

---

## 1. Exercise Catalog

### 1.1. `exercises`
Standard system-managed exercise catalog.

| Column | PostgreSQL Type | Nullable | Default | Constraints & Business Rules |
|---|---|---|---|---|
| `id` | `UUID` | NO | `gen_random_uuid()` | `PK` |
| `code` | `VARCHAR(50)` | NO | — | `UNIQUE`. Immutable uppercase snake_case identifier (e.g., `BARBELL_BENCH_PRESS`). |
| `name` | `VARCHAR(150)` | NO | — | Display name. |
| `description` | `TEXT` | YES | `NULL` | Optional exercise instructions/notes. |
| `exercise_type` | `VARCHAR(30)` | NO | — | `CHECK (exercise_type IN ('WEIGHTED', 'BODYWEIGHT'))`. Immutable once referenced by workout history (deactivate and create a new exercise instead). |
| `is_active` | `BOOLEAN` | NO | `TRUE` | Deactivate instead of hard-deleting. |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | UTC. |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | UTC. |

### 1.2. `muscle_groups`
Configurable muscle group taxonomy.

| Column | PostgreSQL Type | Nullable | Default | Constraints & Business Rules |
|---|---|---|---|---|
| `id` | `UUID` | NO | `gen_random_uuid()` | `PK` |
| `code` | `VARCHAR(50)` | NO | — | `UNIQUE` (e.g., `CHEST`, `TRICEPS`, `QUADS`). |
| `name` | `VARCHAR(100)` | NO | — | Display name. |
| `is_active` | `BOOLEAN` | NO | `TRUE` | Active status. |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | UTC. |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | UTC. |

### 1.3. `exercise_muscle_groups`
Many-to-many mapping between exercises and muscle groups.

| Column | PostgreSQL Type | Nullable | Default | Constraints & Business Rules |
|---|---|---|---|---|
| `exercise_id` | `UUID` | NO | — | `PK`, `FK -> exercises(id) ON DELETE RESTRICT` |
| `muscle_group_id` | `UUID` | NO | — | `PK`, `FK -> muscle_groups(id) ON DELETE RESTRICT` |
| `role` | `VARCHAR(20)` | NO | — | `CHECK (role IN ('PRIMARY', 'SECONDARY'))`. At most one `PRIMARY` per `exercise_id` via partial unique index. |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | UTC. |

---

## 2. Workout Logging

### 2.1. `workout_sessions`
Represents a single workout session performed by a user.

| Column | PostgreSQL Type | Nullable | Default | Constraints & Business Rules |
|---|---|---|---|---|
| `id` | `UUID` | NO | `gen_random_uuid()` | `PK` |
| `user_id` | `UUID` | NO | — | External user identifier (no FK; auth out of scope). |
| `workout_date` | `TIMESTAMPTZ` | NO | — | Actual workout timestamp (UTC). |
| `source_type` | `VARCHAR(20)` | NO | `'MANUAL'` | `CHECK (source_type IN ('MANUAL', 'AI_ASSISTED', 'IMPORTED'))`. Declared source metadata only. |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | Server ingestion timestamp (UTC). |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | UTC. |
| `deleted_at` | `TIMESTAMPTZ` | YES | `NULL` | Soft-delete timestamp. `NULL` = active. |
| `deleted_by` | `UUID` | YES | `NULL` | Actor performing soft delete. `CHECK (deleted_at IS NOT NULL OR deleted_by IS NULL)`. |
| `deletion_reason` | `VARCHAR(500)` | YES | `NULL` | Optional audit reason. |

### 2.2. `workout_exercises`
Exercises performed within a workout session.

| Column | PostgreSQL Type | Nullable | Default | Constraints & Business Rules |
|---|---|---|---|---|
| `id` | `UUID` | NO | `gen_random_uuid()` | `PK` |
| `workout_session_id` | `UUID` | NO | — | `FK -> workout_sessions(id) ON DELETE RESTRICT` |
| `exercise_id` | `UUID` | NO | — | `FK -> exercises(id) ON DELETE RESTRICT` |
| `exercise_name_snapshot` | `VARCHAR(150)` | NO | — | Catalog exercise name at logging time. |
| `exercise_type_snapshot` | `VARCHAR(30)` | NO | — | `CHECK (exercise_type_snapshot IN ('WEIGHTED', 'BODYWEIGHT'))`. |
| `position` | `SMALLINT` | NO | — | `CHECK (position > 0)`. `UNIQUE (workout_session_id, position)`. Allows repeating the same exercise within a session. |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | UTC. |

### 2.3. `workout_sets`
Individual sets performed for a workout exercise.

| Column | PostgreSQL Type | Nullable | Default | Constraints & Business Rules |
|---|---|---|---|---|
| `id` | `UUID` | NO | `gen_random_uuid()` | `PK` |
| `workout_exercise_id` | `UUID` | NO | — | `FK -> workout_exercises(id) ON DELETE RESTRICT` |
| `workout_session_id` | `UUID` | NO | — | Intentionally denormalized. Composite `FK (workout_exercise_id, workout_session_id) -> workout_exercises(id, workout_session_id)`. |
| `set_number` | `SMALLINT` | NO | — | `CHECK (set_number > 0)`. `UNIQUE (workout_exercise_id, set_number)`. |
| `reps` | `INTEGER` | NO | — | `CHECK (reps > 0)`. |
| `original_weight` | `NUMERIC(12,4)` | NO | — | `CHECK (original_weight >= 0)`. Raw weight submitted by the client. |
| `original_unit` | `VARCHAR(20)` | NO | — | `CHECK (LENGTH(TRIM(original_unit)) > 0)`. Validated by `UnitConversionRegistry` in NestJS (not locked to a DB enum for zero-migration unit extensibility). |
| `weight_kg` | `NUMERIC(12,4)` | NO | — | `CHECK (weight_kg >= 0)`. Normalized weight in kilograms. Domain v1 rule: `WEIGHTED` $> 0$, `BODYWEIGHT` $= 0$. |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | UTC. |

---

## 3. Personal Records

### 3.1. `personal_records` (Current Snapshot)
Stores the single current best PR per `(user_id, exercise_id, metric_type)`.

| Column | PostgreSQL Type | Nullable | Default | Constraints & Business Rules |
|---|---|---|---|---|
| `id` | `UUID` | NO | `gen_random_uuid()` | `PK` |
| `user_id` | `UUID` | NO | — | `UNIQUE (user_id, exercise_id, metric_type)` |
| `exercise_id` | `UUID` | NO | — | `FK -> exercises(id) ON DELETE RESTRICT` |
| `metric_type` | `VARCHAR(30)` | NO | — | `CHECK (metric_type IN ('MAX_WEIGHT', 'MAX_SET_VOLUME', 'ESTIMATED_1RM', 'MAX_REPS', 'MAX_SESSION_REPS'))` |
| `best_value` | `NUMERIC(14,4)` | NO | — | `CHECK (best_value > 0)`. |
| `unit` | `VARCHAR(20)` | NO | — | `CHECK (unit IN ('KG', 'REPS', 'KG_REPS'))`. |
| `source_session_id` | `UUID` | NO | — | `FK -> workout_sessions(id) ON DELETE RESTRICT` |
| `source_set_id` | `UUID` | YES | `NULL` | Composite `FK (source_set_id, source_session_id) -> workout_sets(id, workout_session_id)`. `NULL` iff `metric_type = 'MAX_SESSION_REPS'`. |
| `achieved_at` | `TIMESTAMPTZ` | NO | — | Copied from `workout_sessions.workout_date`. |
| `is_active` | `BOOLEAN` | NO | `TRUE` | Set to `FALSE` if all valid source sessions are soft-deleted. |
| `invalidated_at` | `TIMESTAMPTZ` | YES | `NULL` | Must be `NULL` when `is_active = TRUE` and `NOT NULL` when `is_active = FALSE`. |
| `invalidation_reason` | `VARCHAR(500)` | YES | `NULL` | Audit reason for invalidation. |
| `updated_at` | `TIMESTAMPTZ` | NO | `NOW()` | UTC. |

### 3.2. `personal_record_history` (Append-Only Milestones)
Records every time a user achieves a new PR milestone.

| Column | PostgreSQL Type | Nullable | Default | Constraints & Business Rules |
|---|---|---|---|---|
| `id` | `UUID` | NO | `gen_random_uuid()` | `PK` |
| `user_id` | `UUID` | NO | — | User who achieved the PR. |
| `exercise_id` | `UUID` | NO | — | `FK -> exercises(id) ON DELETE RESTRICT` |
| `metric_type` | `VARCHAR(30)` | NO | — | Same `CHECK` as `personal_records.metric_type`. |
| `achieved_value` | `NUMERIC(14,4)` | NO | — | `CHECK (achieved_value > 0)`. |
| `unit` | `VARCHAR(20)` | NO | — | `CHECK (unit IN ('KG', 'REPS', 'KG_REPS'))`. |
| `source_session_id` | `UUID` | NO | — | `FK -> workout_sessions(id) ON DELETE RESTRICT` |
| `source_set_id` | `UUID` | YES | `NULL` | Composite `FK (source_set_id, source_session_id) -> workout_sets(id, workout_session_id)`. |
| `achieved_at` | `TIMESTAMPTZ` | NO | — | Timestamp of the workout session (`workout_date`). |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | Record creation timestamp (UTC). |
| `invalidated_at` | `TIMESTAMPTZ` | YES | `NULL` | Populated when `source_session_id` is soft-deleted. |
| `invalidation_reason` | `VARCHAR(500)` | YES | `NULL` | Audit reason for invalidation. |

---

## 4. Reliability & Audit

### 4.1. `idempotency_keys`
Prevents duplicate workout sessions on client retries and concurrent requests.

| Column | PostgreSQL Type | Nullable | Default | Constraints & Business Rules |
|---|---|---|---|---|
| `id` | `UUID` | NO | `gen_random_uuid()` | `PK` |
| `user_id` | `UUID` | NO | — | `UNIQUE (user_id, idempotency_key)` |
| `idempotency_key` | `VARCHAR(128)` | NO | — | Client-supplied `Idempotency-Key` header. |
| `request_hash` | `VARCHAR(64)` | NO | — | SHA-256 hex digest of the canonical request payload. |
| `status` | `VARCHAR(20)` | NO | `'COMPLETED'` | `CHECK (status IN ('PROCESSING', 'COMPLETED'))`. Committed rows are always `COMPLETED` because insert and finalize occur in the same transaction. |
| `response_status` | `SMALLINT` | YES | `NULL` | Cached HTTP status code (e.g., `201`). |
| `response_body` | `JSONB` | YES | `NULL` | Cached response payload returned on retry. |
| `resource_id` | `UUID` | YES | `NULL` | `FK -> workout_sessions(id) ON DELETE RESTRICT`. |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | UTC. |
| `expires_at` | `TIMESTAMPTZ` | NO | — | Expiration timestamp (default `created_at + 24 hours`) for cleanup. |

### 4.2. `workout_anomalies`
Flags suspicious workout patterns for manual review without blocking legitimate writes.

| Column | PostgreSQL Type | Nullable | Default | Constraints & Business Rules |
|---|---|---|---|---|
| `id` | `UUID` | NO | `gen_random_uuid()` | `PK` |
| `workout_session_id` | `UUID` | NO | — | `FK -> workout_sessions(id) ON DELETE RESTRICT` |
| `anomaly_type` | `VARCHAR(50)` | NO | — | E.g., `WEIGHT_SPIKE`, `EXCESSIVE_SETS`, `EXCESSIVE_REPS`, `HIGH_FREQUENCY_LOGGING`. |
| `severity` | `VARCHAR(20)` | NO | — | `CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH'))` |
| `status` | `VARCHAR(20)` | NO | `'OPEN'` | `CHECK (status IN ('OPEN', 'REVIEWED', 'DISMISSED'))` |
| `details` | `JSONB` | YES | `NULL` | Thresholds, observed values, and baseline context. |
| `created_at` | `TIMESTAMPTZ` | NO | `NOW()` | UTC. |
| `reviewed_at` | `TIMESTAMPTZ` | YES | `NULL` | Review timestamp. |