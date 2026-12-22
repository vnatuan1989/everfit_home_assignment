# P03: Full Prisma Schema (10 Tables) & Custom PostgreSQL 16 Migration

- **Phase:** Phase 2 — Database Schema & Core Migrations
- **Depends On:** `P02` (`DONE`)
- **Status:** `READY`
- **Target Commit Message:** `feat(db): add prisma schema and initial postgres migration with constraints and indexes`

## 1. Objective
Implement the complete approved 10-table PostgreSQL 16 schema in `prisma/schema.prisma` and the matching initial SQL migration under `prisma/migrations/`, including constraints and indexes Prisma DSL cannot express natively (composite FKs, `CHECK` constraints, partial unique/B-Tree indexes, and `pg_trgm` GIN index). This run happens in a remote environment without Docker, so validate everything offline without running `prisma migrate dev`.

## 2. Reference Context (Read First — Source of Truth)
- `@.cursor/rules/00-project-context.mdc`
- `@.cursor/rules/02-database-prisma-postgres.mdc`
- `@.cursor/rules/03-security-hardening.mdc`
- `@ai_docs/DECISION_LOG.md`
- `@application_docs/03_DATABASE_DESIGN/ERD.md`
- `@application_docs/03_DATABASE_DESIGN/DATA_DICTIONARY.md`
- `@application_docs/03_DATABASE_DESIGN/INDEX_STRATEGY.md`

## 3. Allowed Files (Strict Scope)
Create or modify ONLY:
- `prisma/schema.prisma`
- `prisma/migrations/migration_lock.toml`
- `prisma/migrations/<YYYYMMDDHHMMSS>_init_schema/migration.sql`
- `ai_docs/prompts/PROMPT_TRACKER.md` (update `P03` status to `REVIEW` only)

**DO NOT MODIFY:** `src/`, `test/`, `package.json`, `docker-compose.yml`, `Dockerfile`, `README.md`, `application_docs/`, or other files in `ai_docs/`.

## 4. Requirements & Acceptance Criteria
- [ ] **Exact 10 tables in `snake_case` (NO `users` table, NO auth tables):**
  `muscle_groups`, `exercises`, `exercise_muscle_groups`, `workout_sessions`, `workout_exercises`, `workout_sets`, `personal_records`, `personal_record_history`, `idempotency_keys`, `workout_anomalies`.
  Match every column name, nullability, default, precision, and uniqueness rule in `DATA_DICTIONARY.md` and `ERD.md`. If any doc contradicts another, STOP and report the conflict before writing SQL.
- [ ] **Prisma Mapping:** Models in `PascalCase`, fields in `camelCase`, mapped explicitly with `@@map("snake_case")` and `@map("snake_case")`. All UUID primary keys use `@db.Uuid` with `gen_random_uuid()` default (use PostgreSQL built-in `pgcrypto` only if needed; PG 16 provides `gen_random_uuid()` natively).
- [ ] **Weight Storage Invariant:** `workout_sets` stores `original_weight NUMERIC(12,4)`, `original_unit VARCHAR(20)` (NOT DB enum-locked so future units like `stone` need zero migrations), and `weight_kg NUMERIC(12,4)`.
- [ ] **Referential Integrity & Soft Delete:**
  - All foreign keys use `ON DELETE RESTRICT`. Never use `ON DELETE CASCADE` on workouts, PRs, or catalog records.
  - `workout_sessions` includes `deleted_at`, `deleted_by`, `deletion_reason`.
  - Composite FK: `workout_sets -> workout_exercises` on `(workout_exercise_id, workout_session_id)` (ensure matching unique constraint on `workout_exercises`).
  - Composite FK on PR tables (`personal_records`, `personal_record_history`): `(source_set_id, source_session_id) -> workout_sets(id, workout_session_id)` PLUS a single mandatory FK on `source_session_id -> workout_sessions(id)`, and a `CHECK` constraint enforcing `source_set_id IS NULL` iff `metric_type = 'MAX_SESSION_REPS'`.
- [ ] **Indexes & Extensions (per `INDEX_STRATEGY.md`):**
  - `CREATE EXTENSION IF NOT EXISTS pg_trgm;`
  - GIN trigram index on `exercises(name)` for partial-match filtering.
  - Partial B-Tree index on `workout_sessions(user_id, workout_date DESC, id DESC) WHERE deleted_at IS NULL`.
  - All additional indexes, partial unique indexes, and `CHECK` constraints specified in `DATA_DICTIONARY.md` / `INDEX_STRATEGY.md`.
- [ ] **Naming Prefixes (DB layer):** `idx_<table>_<desc>`, `uq_<table>_<desc>`, `fk_<table>_<desc>`, `chk_<table>_<desc>`.
- [ ] **Migration Lock & File:** `prisma/migrations/migration_lock.toml` contains `provider = "postgresql"`. Keep `migration.sql` clean, ordered (extensions -> tables -> PK/unique -> FKs -> CHECKs -> indexes), and idempotent-safe for a fresh PostgreSQL 16 database.
- [ ] **Offline Constraint:** Do NOT run `prisma migrate dev` or `prisma migrate deploy` (no Docker/DB running in this remote environment). Note any Prisma DSL limitations (e.g., partial indexes, `CHECK`, GIN `pg_trgm`) explicitly as SQL-only in migration comments and in your handoff summary so future drift checks are documented.

## 5. Security Checklist
- [ ] No hardcoded credentials or connection strings in `schema.prisma` or `migration.sql`.
- [ ] No `SECURITY DEFINER`, triggers calling dynamic SQL, or superuser-only settings beyond standard `CREATE EXTENSION IF NOT EXISTS pg_trgm`.
- [ ] `CHECK` constraints protect numeric invariants (e.g., non-negative reps/weights/counts per `DATA_DICTIONARY.md`).
- [ ] All user-owned tables carry `user_id UUID NOT NULL` where specified in `DATA_DICTIONARY.md` to support tenant/user scoping.

## 6. Verification Gate (Offline — Run & Paste Exact Output)
- `npx prisma format --check`
- `npx prisma validate`
- `npx prisma generate`
- `npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script` (cross-check column/FK parity against your custom `migration.sql`; do NOT overwrite your custom SQL constraints/indexes)
- `npm run lint`
- `npm run typecheck`
- `npm test`
- `npm run build`
- `git status -u`

*(Note in `PROMPT_TRACKER.md`: live `prisma migrate deploy` + PG16 constraint/index test pending until Docker or PG16 test DB is available.)*