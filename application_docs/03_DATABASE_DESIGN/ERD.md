# Everfit Workout Logging API — Physical ERD

**Document:** Entity Relationship Diagram (Physical)  
**Version:** 1.0  
**Status:** Approved  
**Last Updated:** 2026-12-21  

---

## 1. Design Principles & Scope Alignment

- **Database Engine:** PostgreSQL (managed via Prisma ORM + custom SQL migrations for advanced constraints and indexes).
- **No `users` Table:** Authentication and user management are out of scope; `user_id` is stored as a `UUID` external identifier.
- **Controlled Exercise Catalog:** Clients cannot submit arbitrary free-text exercise names. Every logged exercise references an active `exercises.id` while storing `exercise_name_snapshot` and `exercise_type_snapshot` to preserve historical display accuracy.
- **Weight Normalization & Extensibility:** `workout_sets` stores `original_weight NUMERIC(12,4)`, `original_unit VARCHAR(20)` (unconstrained by DB enums so new units like `stone` require zero DB migrations), and normalized `weight_kg NUMERIC(12,4)`.
- **PR Persistence & Traceability:** Maintains both `personal_records` (current active snapshot) and `personal_record_history` (append-only milestones) with full traceability back to `source_session_id` and `source_set_id`.
- **Soft Delete & Referential Integrity:** `workout_sessions` uses soft deletion (`deleted_at`, `deleted_by`, `deletion_reason`). All foreign keys enforce `ON DELETE RESTRICT` to prevent physical deletions from corrupting history or derived PRs.

---

## 2. Table Groups (10 Tables)

| Domain Group | Tables | Responsibility |
|---|---|---|
| **Exercise Catalog** | `exercises`, `muscle_groups`, `exercise_muscle_groups` | Controlled exercise definitions and configurable muscle-group mappings |
| **Workout Logging** | `workout_sessions`, `workout_exercises`, `workout_sets` | Atomic session, exercise, and set persistence with original & normalized weights |
| **Personal Records** | `personal_records`, `personal_record_history` | Current PR snapshots and append-only achievement history |
| **Reliability & Audit** | `idempotency_keys`, `workout_anomalies` | Duplicate-request prevention and rule-based anomaly flagging |

---

## 3. Physical ERD (Mermaid)

```mermaid
erDiagram
    MUSCLE_GROUPS {
        uuid id PK
        varchar code UK
        varchar name
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }

    EXERCISES {
        uuid id PK
        varchar code UK
        varchar name
        text description
        varchar exercise_type
        boolean is_active
        timestamptz created_at
        timestamptz updated_at
    }

    EXERCISE_MUSCLE_GROUPS {
        uuid exercise_id PK,FK
        uuid muscle_group_id PK,FK
        varchar role
        timestamptz created_at
    }

    WORKOUT_SESSIONS {
        uuid id PK
        uuid user_id
        timestamptz workout_date
        varchar source_type
        timestamptz created_at
        timestamptz updated_at
        timestamptz deleted_at
        uuid deleted_by
        varchar deletion_reason
    }

    WORKOUT_EXERCISES {
        uuid id PK
        uuid workout_session_id FK
        uuid exercise_id FK
        varchar exercise_name_snapshot
        varchar exercise_type_snapshot
        smallint position
        timestamptz created_at
    }

    WORKOUT_SETS {
        uuid id PK
        uuid workout_exercise_id FK
        uuid workout_session_id FK
        smallint set_number
        integer reps
        numeric original_weight
        varchar original_unit
        numeric weight_kg
        timestamptz created_at
    }

    PERSONAL_RECORDS {
        uuid id PK
        uuid user_id
        uuid exercise_id FK
        varchar metric_type
        numeric best_value
        varchar unit
        uuid source_session_id FK
        uuid source_set_id FK
        timestamptz achieved_at
        boolean is_active
        timestamptz invalidated_at
        varchar invalidation_reason
        timestamptz updated_at
    }

    PERSONAL_RECORD_HISTORY {
        uuid id PK
        uuid user_id
        uuid exercise_id FK
        varchar metric_type
        numeric achieved_value
        varchar unit
        uuid source_session_id FK
        uuid source_set_id FK
        timestamptz achieved_at
        timestamptz created_at
        timestamptz invalidated_at
        varchar invalidation_reason
    }

    WORKOUT_ANOMALIES {
        uuid id PK
        uuid workout_session_id FK
        varchar anomaly_type
        varchar severity
        varchar status
        jsonb details
        timestamptz created_at
        timestamptz reviewed_at
    }

    IDEMPOTENCY_KEYS {
        uuid id PK
        uuid user_id
        varchar idempotency_key
        varchar request_hash
        varchar status
        smallint response_status
        jsonb response_body
        uuid resource_id FK
        timestamptz created_at
        timestamptz expires_at
    }

    MUSCLE_GROUPS ||--o{ EXERCISE_MUSCLE_GROUPS : "contains"
    EXERCISES ||--o{ EXERCISE_MUSCLE_GROUPS : "maps"
    EXERCISES ||--o{ WORKOUT_EXERCISES : "selected"
    WORKOUT_SESSIONS ||--|{ WORKOUT_EXERCISES : "contains"
    WORKOUT_EXERCISES ||--|{ WORKOUT_SETS : "contains"
    WORKOUT_SESSIONS ||--|{ WORKOUT_SETS : "composite_fk"
    WORKOUT_SESSIONS ||--o{ WORKOUT_ANOMALIES : "flagged"
    EXERCISES ||--o{ PERSONAL_RECORDS : "tracks"
    EXERCISES ||--o{ PERSONAL_RECORD_HISTORY : "records"
    WORKOUT_SESSIONS ||--o{ PERSONAL_RECORDS : "achieved_in"
    WORKOUT_SESSIONS ||--o{ PERSONAL_RECORD_HISTORY : "achieved_in"
    WORKOUT_SETS |o--o{ PERSONAL_RECORDS : "source_set"
    WORKOUT_SETS |o--o{ PERSONAL_RECORD_HISTORY : "source_set"
    WORKOUT_SESSIONS |o--o{ IDEMPOTENCY_KEYS : "resource_ref"
```

---

## 4. Core PostgreSQL Integrity Constraints (Custom SQL Migration)

Constraints that go beyond standard Prisma schema syntax are enforced directly in PostgreSQL via custom SQL migrations:

```sql
-- 1. Enforce at most one PRIMARY muscle group per exercise
CREATE UNIQUE INDEX uq_exercise_primary_muscle
  ON exercise_muscle_groups (exercise_id)
  WHERE role = 'PRIMARY';

-- 2. Composite Unique & FK ensuring every set belongs to the same session as its exercise
ALTER TABLE workout_exercises
  ADD CONSTRAINT uq_workout_exercise_session UNIQUE (id, workout_session_id);

ALTER TABLE workout_sets
  ADD CONSTRAINT fk_set_exercise_session
  FOREIGN KEY (workout_exercise_id, workout_session_id)
  REFERENCES workout_exercises (id, workout_session_id)
  ON DELETE RESTRICT;

ALTER TABLE workout_sets
  ADD CONSTRAINT uq_workout_set_session UNIQUE (id, workout_session_id);

-- 3. Composite FK + CHECK constraints on Personal Records & History
-- Note: Single FK on source_session_id is retained alongside composite FK because
-- PostgreSQL MATCH SIMPLE skips composite FK checks when source_set_id IS NULL.
ALTER TABLE personal_records
  ADD CONSTRAINT fk_pr_source_set_session
  FOREIGN KEY (source_set_id, source_session_id)
  REFERENCES workout_sets (id, workout_session_id)
  ON DELETE RESTRICT;

ALTER TABLE personal_records
  ADD CONSTRAINT chk_pr_metric_source_set CHECK (
    (metric_type = 'MAX_SESSION_REPS' AND source_set_id IS NULL) OR
    (metric_type <> 'MAX_SESSION_REPS' AND source_set_id IS NOT NULL)
  );

ALTER TABLE personal_records
  ADD CONSTRAINT chk_pr_active_invalidation CHECK (
    (is_active = TRUE AND invalidated_at IS NULL) OR
    (is_active = FALSE AND invalidated_at IS NOT NULL)
  );

ALTER TABLE personal_record_history
  ADD CONSTRAINT fk_prh_source_set_session
  FOREIGN KEY (source_set_id, source_session_id)
  REFERENCES workout_sets (id, workout_session_id)
  ON DELETE RESTRICT;

ALTER TABLE personal_record_history
  ADD CONSTRAINT chk_prh_metric_source_set CHECK (
    (metric_type = 'MAX_SESSION_REPS' AND source_set_id IS NULL) OR
    (metric_type <> 'MAX_SESSION_REPS' AND source_set_id IS NOT NULL)
  );
```