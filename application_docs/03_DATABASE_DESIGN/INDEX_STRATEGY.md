# Everfit Workout Logging API — Index Strategy

**Document:** Database Index Strategy  
**Version:** 1.0  
**Status:** Approved  
**Last Updated:** 2026-12-21  

---

## 1. Indexing Goals

All indexes are designed around the primary query workloads required to sustain **$\ge 50{,}000$ workout records per user**:
1. **Workout History & Cursor Pagination** (`user_id`, date range, soft-delete filter, deterministic ordering).
2. **Partial-Match Exercise Name Search** (`ILIKE '%bench%'`) without full sequential scans.
3. **Muscle Group Filtering** via `exercise_muscle_groups`.
4. **O(1) PR Snapshot Reads & Atomic Upserts**.
5. **Fast Soft-Delete PR Invalidation & Recalculation**.
6. **Race-Free Idempotency Enforcement**.

---

## 2. Index Catalog

| Table | Index Name | Definition | Type | Target Access Pattern |
|---|---|---|---|---|
| `exercises` | `uq_exercises_code` | `(code)` | UNIQUE B-Tree | Catalog lookup by stable code during workout logging & seeding |
| `exercises` | `idx_exercises_active_name` | `(name) WHERE is_active = TRUE` | Partial B-Tree | Active catalog listing sorted alphabetically |
| `exercises` | `idx_exercises_name_trgm` | `USING GIN (name gin_trgm_ops)` | GIN (`pg_trgm`) | Case-insensitive partial-match search on catalog exercise names |
| `exercise_muscle_groups` | `uq_exercise_primary_muscle` | `(exercise_id) WHERE role = 'PRIMARY'` | Partial UNIQUE | Enforce at most one `PRIMARY` muscle group per exercise |
| `exercise_muscle_groups` | `idx_emg_muscle_exercise` | `(muscle_group_id, exercise_id)` | B-Tree | Filter workout history or catalog by muscle group |
| `workout_sessions` | `idx_ws_user_date_id_active` | `(user_id, workout_date DESC, id DESC) WHERE deleted_at IS NULL` | Partial B-Tree | **Hot path:** Workout history, date-range filtering, and deterministic cursor pagination |
| `workout_exercises` | `uq_we_session_position` | `(workout_session_id, position)` | UNIQUE B-Tree | Ordered retrieval of exercises within a session |
| `workout_exercises` | `uq_workout_exercise_session` | `(id, workout_session_id)` | UNIQUE B-Tree | Supports composite FK from `workout_sets` |
| `workout_exercises` | `idx_we_exercise_session` | `(exercise_id, workout_session_id)` | B-Tree | Filter history by `exercise_id` and fetch candidates during PR recalculation |
| `workout_exercises` | `idx_we_name_snapshot_trgm` | `USING GIN (exercise_name_snapshot gin_trgm_ops)` | GIN (`pg_trgm`) | Case-insensitive partial-match search (`ILIKE '%keyword%'`) on historical exercise names |
| `workout_sets` | `uq_wset_exercise_number` | `(workout_exercise_id, set_number)` | UNIQUE B-Tree | Ordered retrieval of sets within an exercise |
| `workout_sets` | `uq_workout_set_session` | `(id, workout_session_id)` | UNIQUE B-Tree | Supports composite FK from `personal_records` and `personal_record_history` |
| `workout_sets` | `idx_wset_session` | `(workout_session_id)` | B-Tree | Batch-load all sets for a paginated page of sessions (eliminates N+1 queries) |
| `personal_records` | `uq_pr_user_exercise_metric` | `(user_id, exercise_id, metric_type)` | UNIQUE B-Tree | **Hot path:** O(1) current PR snapshot lookup and atomic conditional upsert |
| `personal_records` | `idx_pr_source_session` | `(source_session_id)` | B-Tree | **Soft-delete path:** Locate affected PR snapshots when a session is soft-deleted |
| `personal_record_history` | `idx_prh_user_ex_metric_date` | `(user_id, exercise_id, metric_type, achieved_at DESC, id DESC) WHERE invalidated_at IS NULL` | Partial B-Tree | Ordered PR progression history per user and exercise |
| `personal_record_history` | `idx_prh_source_session` | `(source_session_id)` | B-Tree | **Soft-delete path:** Mark history records as invalidated for a deleted session |
| `idempotency_keys` | `uq_idem_user_key` | `(user_id, idempotency_key)` | UNIQUE B-Tree | Atomic race-condition handling and retry lookup |
| `idempotency_keys` | `idx_idem_expires_at` | `(expires_at)` | B-Tree | Periodic cleanup of expired idempotency records |
| `workout_anomalies` | `idx_wa_session_status` | `(workout_session_id, status)` | B-Tree | Lookup open anomaly flags for a session |

---

## 3. PostgreSQL Extension & Custom Index DDL

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX idx_exercises_name_trgm
  ON exercises USING GIN (name gin_trgm_ops);

CREATE INDEX idx_we_name_snapshot_trgm
  ON workout_exercises USING GIN (exercise_name_snapshot gin_trgm_ops);

CREATE INDEX idx_ws_user_date_id_active
  ON workout_sessions (user_id, workout_date DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX idx_prh_user_ex_metric_date
  ON personal_record_history (user_id, exercise_id, metric_type, achieved_at DESC, id DESC)
  WHERE invalidated_at IS NULL;
```

---

## 4. Phase 6 Verification Plan (`EXPLAIN ANALYZE`)

During **Phase 6 — Security, Reliability & Performance Validation**, we will seed **$\ge 50{,}000$ workout records** for a benchmark user and inspect `EXPLAIN (ANALYZE, BUFFERS)` plans for:
1. Deep cursor pagination on `workout_sessions` (`WHERE user_id = $1 AND deleted_at IS NULL AND (workout_date, id) < ($2, $3)`).
2. Combined filter query (`date range + muscle_group + exerciseName ILIKE '%press%'`).
3. Period-Best PR time-range comparison (`periodA` vs. `periodB`).
4. PR recalculation triggered by soft-deleting a session holding an active PR.

Any redundant or under-utilized index identified by actual query plans will be pruned or tuned and documented in `DECISION_LOG.md`.