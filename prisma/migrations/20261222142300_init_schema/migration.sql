-- P03 initial schema for PostgreSQL 16.
-- Prisma DSL cannot express CHECK constraints, partial indexes, or GIN pg_trgm
-- indexes. Those objects exist only in this custom SQL migration.
-- Live `prisma migrate deploy` is deferred until a PostgreSQL 16 database is available.

-- ---------------------------------------------------------------------------
-- Extensions
-- ---------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
CREATE TABLE muscle_groups (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  code VARCHAR(50) NOT NULL,
  name VARCHAR(100) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT pk_muscle_groups PRIMARY KEY (id)
);

CREATE TABLE exercises (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  code VARCHAR(50) NOT NULL,
  name VARCHAR(150) NOT NULL,
  description TEXT,
  exercise_type VARCHAR(30) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT pk_exercises PRIMARY KEY (id)
);

CREATE TABLE exercise_muscle_groups (
  exercise_id UUID NOT NULL,
  muscle_group_id UUID NOT NULL,
  role VARCHAR(20) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT pk_exercise_muscle_groups PRIMARY KEY (exercise_id, muscle_group_id)
);

CREATE TABLE workout_sessions (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  workout_date TIMESTAMPTZ NOT NULL,
  source_type VARCHAR(20) NOT NULL DEFAULT 'MANUAL',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  deleted_by UUID,
  deletion_reason VARCHAR(500),
  CONSTRAINT pk_workout_sessions PRIMARY KEY (id)
);

CREATE TABLE workout_exercises (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  workout_session_id UUID NOT NULL,
  exercise_id UUID NOT NULL,
  exercise_name_snapshot VARCHAR(150) NOT NULL,
  exercise_type_snapshot VARCHAR(30) NOT NULL,
  position SMALLINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT pk_workout_exercises PRIMARY KEY (id)
);

CREATE TABLE workout_sets (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  workout_exercise_id UUID NOT NULL,
  workout_session_id UUID NOT NULL,
  set_number SMALLINT NOT NULL,
  reps INTEGER NOT NULL,
  original_weight NUMERIC(12, 4) NOT NULL,
  original_unit VARCHAR(20) NOT NULL,
  weight_kg NUMERIC(12, 4) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT pk_workout_sets PRIMARY KEY (id)
);

CREATE TABLE personal_records (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  exercise_id UUID NOT NULL,
  metric_type VARCHAR(30) NOT NULL,
  best_value NUMERIC(14, 4) NOT NULL,
  unit VARCHAR(20) NOT NULL,
  source_session_id UUID NOT NULL,
  source_set_id UUID,
  achieved_at TIMESTAMPTZ NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  invalidated_at TIMESTAMPTZ,
  invalidation_reason VARCHAR(500),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT pk_personal_records PRIMARY KEY (id)
);

CREATE TABLE personal_record_history (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  exercise_id UUID NOT NULL,
  metric_type VARCHAR(30) NOT NULL,
  achieved_value NUMERIC(14, 4) NOT NULL,
  unit VARCHAR(20) NOT NULL,
  source_session_id UUID NOT NULL,
  source_set_id UUID,
  achieved_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  invalidated_at TIMESTAMPTZ,
  invalidation_reason VARCHAR(500),
  CONSTRAINT pk_personal_record_history PRIMARY KEY (id)
);

CREATE TABLE idempotency_keys (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL,
  idempotency_key VARCHAR(128) NOT NULL,
  request_hash VARCHAR(64) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'COMPLETED',
  response_status SMALLINT,
  response_body JSONB,
  resource_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT pk_idempotency_keys PRIMARY KEY (id)
);

CREATE TABLE workout_anomalies (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  workout_session_id UUID NOT NULL,
  anomaly_type VARCHAR(50) NOT NULL,
  severity VARCHAR(20) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'OPEN',
  details JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ,
  CONSTRAINT pk_workout_anomalies PRIMARY KEY (id)
);

-- ---------------------------------------------------------------------------
-- Unique constraints
-- ---------------------------------------------------------------------------
ALTER TABLE muscle_groups
  ADD CONSTRAINT uq_muscle_groups_code UNIQUE (code);

ALTER TABLE exercises
  ADD CONSTRAINT uq_exercises_code UNIQUE (code);

ALTER TABLE workout_exercises
  ADD CONSTRAINT uq_we_session_position UNIQUE (workout_session_id, position);

ALTER TABLE workout_exercises
  ADD CONSTRAINT uq_workout_exercise_session UNIQUE (id, workout_session_id);

ALTER TABLE workout_sets
  ADD CONSTRAINT uq_wset_exercise_number UNIQUE (workout_exercise_id, set_number);

ALTER TABLE workout_sets
  ADD CONSTRAINT uq_workout_set_session UNIQUE (id, workout_session_id);

ALTER TABLE personal_records
  ADD CONSTRAINT uq_pr_user_exercise_metric UNIQUE (user_id, exercise_id, metric_type);

ALTER TABLE idempotency_keys
  ADD CONSTRAINT uq_idem_user_key UNIQUE (user_id, idempotency_key);

-- ---------------------------------------------------------------------------
-- Foreign keys (all ON DELETE RESTRICT)
-- ---------------------------------------------------------------------------
ALTER TABLE exercise_muscle_groups
  ADD CONSTRAINT fk_exercise_muscle_groups_exercise_id
  FOREIGN KEY (exercise_id) REFERENCES exercises (id)
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE exercise_muscle_groups
  ADD CONSTRAINT fk_exercise_muscle_groups_muscle_group_id
  FOREIGN KEY (muscle_group_id) REFERENCES muscle_groups (id)
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE workout_exercises
  ADD CONSTRAINT fk_workout_exercises_workout_session_id
  FOREIGN KEY (workout_session_id) REFERENCES workout_sessions (id)
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE workout_exercises
  ADD CONSTRAINT fk_workout_exercises_exercise_id
  FOREIGN KEY (exercise_id) REFERENCES exercises (id)
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE workout_sets
  ADD CONSTRAINT fk_workout_sets_workout_session_id
  FOREIGN KEY (workout_session_id) REFERENCES workout_sessions (id)
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE workout_sets
  ADD CONSTRAINT fk_set_exercise_session
  FOREIGN KEY (workout_exercise_id, workout_session_id)
  REFERENCES workout_exercises (id, workout_session_id)
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE personal_records
  ADD CONSTRAINT fk_personal_records_exercise_id
  FOREIGN KEY (exercise_id) REFERENCES exercises (id)
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE personal_records
  ADD CONSTRAINT fk_personal_records_source_session_id
  FOREIGN KEY (source_session_id) REFERENCES workout_sessions (id)
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE personal_records
  ADD CONSTRAINT fk_pr_source_set_session
  FOREIGN KEY (source_set_id, source_session_id)
  REFERENCES workout_sets (id, workout_session_id)
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE personal_record_history
  ADD CONSTRAINT fk_personal_record_history_exercise_id
  FOREIGN KEY (exercise_id) REFERENCES exercises (id)
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE personal_record_history
  ADD CONSTRAINT fk_personal_record_history_source_session_id
  FOREIGN KEY (source_session_id) REFERENCES workout_sessions (id)
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE personal_record_history
  ADD CONSTRAINT fk_prh_source_set_session
  FOREIGN KEY (source_set_id, source_session_id)
  REFERENCES workout_sets (id, workout_session_id)
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE idempotency_keys
  ADD CONSTRAINT fk_idempotency_keys_resource_id
  FOREIGN KEY (resource_id) REFERENCES workout_sessions (id)
  ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE workout_anomalies
  ADD CONSTRAINT fk_workout_anomalies_workout_session_id
  FOREIGN KEY (workout_session_id) REFERENCES workout_sessions (id)
  ON DELETE RESTRICT ON UPDATE RESTRICT;

-- ---------------------------------------------------------------------------
-- CHECK constraints
-- ---------------------------------------------------------------------------
ALTER TABLE exercises
  ADD CONSTRAINT chk_exercises_exercise_type
  CHECK (exercise_type IN ('WEIGHTED', 'BODYWEIGHT'));

ALTER TABLE exercise_muscle_groups
  ADD CONSTRAINT chk_exercise_muscle_groups_role
  CHECK (role IN ('PRIMARY', 'SECONDARY'));

ALTER TABLE workout_sessions
  ADD CONSTRAINT chk_workout_sessions_source_type
  CHECK (source_type IN ('MANUAL', 'AI_ASSISTED', 'IMPORTED'));

ALTER TABLE workout_sessions
  ADD CONSTRAINT chk_workout_sessions_deleted_by
  CHECK (deleted_at IS NOT NULL OR deleted_by IS NULL);

ALTER TABLE workout_exercises
  ADD CONSTRAINT chk_workout_exercises_exercise_type_snapshot
  CHECK (exercise_type_snapshot IN ('WEIGHTED', 'BODYWEIGHT'));

ALTER TABLE workout_exercises
  ADD CONSTRAINT chk_workout_exercises_position
  CHECK (position > 0);

ALTER TABLE workout_sets
  ADD CONSTRAINT chk_workout_sets_set_number
  CHECK (set_number > 0);

ALTER TABLE workout_sets
  ADD CONSTRAINT chk_workout_sets_reps
  CHECK (reps > 0);

ALTER TABLE workout_sets
  ADD CONSTRAINT chk_workout_sets_original_weight
  CHECK (original_weight >= 0);

ALTER TABLE workout_sets
  ADD CONSTRAINT chk_workout_sets_original_unit
  CHECK (LENGTH(TRIM(original_unit)) > 0);

ALTER TABLE workout_sets
  ADD CONSTRAINT chk_workout_sets_weight_kg
  CHECK (weight_kg >= 0);

ALTER TABLE personal_records
  ADD CONSTRAINT chk_personal_records_metric_type
  CHECK (metric_type IN ('MAX_WEIGHT', 'MAX_SET_VOLUME', 'ESTIMATED_1RM', 'MAX_REPS', 'MAX_SESSION_REPS'));

ALTER TABLE personal_records
  ADD CONSTRAINT chk_personal_records_best_value
  CHECK (best_value > 0);

ALTER TABLE personal_records
  ADD CONSTRAINT chk_personal_records_unit
  CHECK (unit IN ('KG', 'REPS', 'KG_REPS'));

ALTER TABLE personal_records
  ADD CONSTRAINT chk_pr_metric_source_set
  CHECK (
    (metric_type = 'MAX_SESSION_REPS' AND source_set_id IS NULL) OR
    (metric_type <> 'MAX_SESSION_REPS' AND source_set_id IS NOT NULL)
  );

ALTER TABLE personal_records
  ADD CONSTRAINT chk_pr_active_invalidation
  CHECK (
    (is_active = TRUE AND invalidated_at IS NULL) OR
    (is_active = FALSE AND invalidated_at IS NOT NULL)
  );

ALTER TABLE personal_record_history
  ADD CONSTRAINT chk_personal_record_history_metric_type
  CHECK (metric_type IN ('MAX_WEIGHT', 'MAX_SET_VOLUME', 'ESTIMATED_1RM', 'MAX_REPS', 'MAX_SESSION_REPS'));

ALTER TABLE personal_record_history
  ADD CONSTRAINT chk_personal_record_history_achieved_value
  CHECK (achieved_value > 0);

ALTER TABLE personal_record_history
  ADD CONSTRAINT chk_personal_record_history_unit
  CHECK (unit IN ('KG', 'REPS', 'KG_REPS'));

ALTER TABLE personal_record_history
  ADD CONSTRAINT chk_prh_metric_source_set
  CHECK (
    (metric_type = 'MAX_SESSION_REPS' AND source_set_id IS NULL) OR
    (metric_type <> 'MAX_SESSION_REPS' AND source_set_id IS NOT NULL)
  );

ALTER TABLE idempotency_keys
  ADD CONSTRAINT chk_idempotency_keys_status
  CHECK (status IN ('PROCESSING', 'COMPLETED'));

ALTER TABLE workout_anomalies
  ADD CONSTRAINT chk_workout_anomalies_severity
  CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH'));

ALTER TABLE workout_anomalies
  ADD CONSTRAINT chk_workout_anomalies_status
  CHECK (status IN ('OPEN', 'REVIEWED', 'DISMISSED'));

-- ---------------------------------------------------------------------------
-- Indexes
-- Partial, GIN, and DESC indexes below are SQL-only; Prisma DSL cannot express them.
-- ---------------------------------------------------------------------------
CREATE INDEX idx_exercises_active_name
  ON exercises (name)
  WHERE is_active = TRUE;

CREATE INDEX idx_exercises_name_trgm
  ON exercises USING GIN (name gin_trgm_ops);

CREATE UNIQUE INDEX uq_exercise_primary_muscle
  ON exercise_muscle_groups (exercise_id)
  WHERE role = 'PRIMARY';

CREATE INDEX idx_emg_muscle_exercise
  ON exercise_muscle_groups (muscle_group_id, exercise_id);

CREATE INDEX idx_ws_user_date_id_active
  ON workout_sessions (user_id, workout_date DESC, id DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX idx_we_exercise_session
  ON workout_exercises (exercise_id, workout_session_id);

CREATE INDEX idx_we_name_snapshot_trgm
  ON workout_exercises USING GIN (exercise_name_snapshot gin_trgm_ops);

CREATE INDEX idx_wset_session
  ON workout_sets (workout_session_id);

CREATE INDEX idx_pr_source_session
  ON personal_records (source_session_id);

CREATE INDEX idx_prh_user_ex_metric_date
  ON personal_record_history (user_id, exercise_id, metric_type, achieved_at DESC, id DESC)
  WHERE invalidated_at IS NULL;

CREATE INDEX idx_prh_source_session
  ON personal_record_history (source_session_id);

CREATE INDEX idx_idem_expires_at
  ON idempotency_keys (expires_at);

CREATE INDEX idx_wa_session_status
  ON workout_anomalies (workout_session_id, status);
