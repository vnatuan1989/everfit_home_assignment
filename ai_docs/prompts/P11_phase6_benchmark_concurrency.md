# P11: 50K+ Synthetic Dataset Generator, `EXPLAIN (ANALYZE, BUFFERS)` Benchmarks & Concurrency Stress Suite

- **Phase:** Phase 6 — Hardening, Benchmarks & Verification
- **Depends On:** `P10` / `P10a` (`DONE` — `bb18495`)
- **Status:** `READY`
- **Target Commit Message:** `perf(benchmark): add 50K+ dataset generator, EXPLAIN ANALYZE benchmarks, and concurrency stress tests`

## 1. Objective
1. Build a deterministic, isolated **50K+ workout-set dataset generator** (`scripts/seed-benchmark-data.ts`) and cleanup mode against local Docker PostgreSQL 16.
2. Run real **`EXPLAIN (ANALYZE, BUFFERS)`** benchmarks (`scripts/run-explain-benchmarks.ts`) against the 50K+ dataset covering all critical read, PR, anomaly, and soft-delete queries — specifically validating the index and query questions carried over from `P07`–`P10a`.
3. Document actual measured execution plans, row counts, buffer hits/reads, and concrete index-tuning recommendations in `application_docs/03_DATABASE_DESIGN/PERFORMANCE_NOTES.md`.
4. Add a dedicated PostgreSQL 16 **concurrency stress test suite** (`test/concurrency.e2e-spec.ts`) proving deadlock-free serialization (`40P01` absent) and PR/idempotency integrity under high contention.

## 2. Reference Context (Read First)
- `@.cursor/rules/00-project-context.mdc`
- `@.cursor/rules/01-nestjs-coding-conventions.mdc`
- `@.cursor/rules/02-database-prisma-postgres.mdc`
- `@.cursor/rules/03-security-hardening.mdc`
- `@.cursor/rules/04-testing-and-quality.mdc`
- `@application_docs/03_DATABASE_DESIGN/INDEX_STRATEGY.md`
- `@application_docs/03_DATABASE_DESIGN/DATA_DICTIONARY.md`
- `@prisma/migrations/20261222142300_init_schema/migration.sql`
- `@src/modules/workout-history/workout-history.service.ts`
- `@src/modules/personal-records/personal-records.repository.ts`
- `@src/modules/anomaly-detection/anomaly-detection.repository.ts`
- `@src/modules/workout-logging/workout-logging.service.ts`

## 3. Allowed Files (Strict Scope)
Create or modify ONLY:
- `scripts/benchmark-constants.ts` (shared isolated benchmark UUID prefix/config)
- `scripts/seed-benchmark-data.ts` (deterministic 50K+ dataset generator + `--cleanup` support)
- `scripts/run-explain-benchmarks.ts` (runs `ANALYZE` + `EXPLAIN (ANALYZE, BUFFERS)` on live PG16 and prints formatted Markdown/summary output)
- `package.json` (ONLY to add convenience npm scripts such as `bench:seed`, `bench:explain`, `bench:cleanup` — do NOT add or upgrade dependencies)
- `application_docs/03_DATABASE_DESIGN/PERFORMANCE_NOTES.md` (real benchmark measurements, actual PG16 plans, and index tuning analysis)
- `test/concurrency.e2e-spec.ts` (live PG16 concurrency stress tests)
- `ai_docs/prompts/PROMPT_TRACKER.md` (set `P11` status to `REVIEW` only; do NOT mark `DONE` and do NOT alter prior hashes)

**DO NOT MODIFY:** `prisma/schema.prisma`, `prisma/migrations/*`, `prisma/seed*.ts`, `src/*`, `Dockerfile`, `docker-compose.yml`, `README.md`, `AI_WORKFLOW.md`, or existing E2E specs (`test/*.e2e-spec.ts`).
**Important:** Benchmark the deployed `P03` schema as-is first so `PERFORMANCE_NOTES.md` reflects honest real measurements; record any recommended future index migrations (exact DDL + trade-offs) inside `PERFORMANCE_NOTES.md` rather than altering `prisma/migrations/*`.

## 4. Requirements & Acceptance Criteria
- [ ] **50K+ Synthetic Dataset Generator (`scripts/seed-benchmark-data.ts`):**
  - Connects via `PrismaClient` (reading `DATABASE_URL` from `.env`/env; fail fast if unset) and ensures the catalog seed (`exercises` / `muscle_groups`) exists before generating data.
  - Uses a **dedicated, isolated UUID namespace** (e.g., `bbbbbbbb-0000-4000-8000-0000000000XX` for benchmark users) that never overlaps with E2E test user IDs (`550e8400-...`).
  - Generates at least **50,000+ `workout_sets`** (target ~55,000–60,000 sets across ~5,000+ `workout_sessions` and ~15,000+ `workout_exercises`, spanning ~20–50 users including 1–2 "heavy" benchmark users with ~1,000+ sessions so single-user queries are genuinely stressed).
  - Includes realistic variety: both `WEIGHTED` and `BODYWEIGHT` exercises, both `kg` and `lb` origins, ~5% soft-deleted sessions (`deleted_at IS NOT NULL`), populated `personal_records` & `personal_record_history` snapshots for the benchmark users, and timestamps truncated to **millisecond precision** (`date_trunc('milliseconds', ...)` or `.setUTCMilliseconds(...)` on JS `Date` — respecting the `P07` cursor note).
  - Uses fast batched inserts (`createMany` in chunks or parameterized SQL bulk generation) so seeding finishes in well under 30 seconds, and runs `ANALYZE` on all populated tables at the end.
  - Supports `--cleanup` (idempotent deletion of benchmark users' rows in strict `ON DELETE RESTRICT` child-to-parent order: `workout_anomalies` → `personal_record_history` → `personal_records` → `idempotency_keys` → `workout_sets` → `workout_exercises` → `workout_sessions`) and prints exact final row counts.
- [ ] **Real `EXPLAIN (ANALYZE, BUFFERS)` Benchmark Runner (`scripts/run-explain-benchmarks.ts`):**
  - Runs strictly against live Docker PG16 after seeding the 50K+ dataset, using parameterized `Prisma.sql` (`EXPLAIN (ANALYZE, BUFFERS) ...` — zero `queryRawUnsafe`, zero user-string concatenation).
  - Benchmarks the exact production SQL patterns from the codebase on the heavy benchmark user:
    1. **Q1 — Workout History (`exerciseName` partial match + UTC date range + cursor page 1 & deep page):** `ILIKE '%bench%' ESCAPE '\'` with `pg_trgm` GIN + `deleted_at IS NULL` + `(workout_date DESC, id DESC)` keyset pagination.
    2. **Q2 — Workout History (`muscleGroup` filter + date range):** `EXISTS` join against `exercise_muscle_groups` + `muscle_groups`.
    3. **Q3 — Workout History (`batchLoadChildren`):** measure the `workout_exercises` + `workout_sets` batch query with the `workout_sessions` filter flagged in `P07`.
    4. **Q4 — PR Snapshot Read (`personal_records`):** active snapshots by `(user_id, is_active = TRUE)` and by `(user_id, exercise_id, is_active = TRUE)`.
    5. **Q5 — PR Progression History (`personal_record_history`):** `(user_id, exercise_id, invalidated_at IS NULL)` ordered by `(achieved_at DESC, id DESC) LIMIT 100`.
    6. **Q6 — Period-Best Compare / Rebuild Active Sessions (`findActiveSessionsForExercise`):** heavy user query over a 30-day window and full-history rebuild scan (documenting the in-memory aggregation trade-off flagged in `P09`).
    7. **Q7 — Anomaly Baseline Pushdown (`P10a` `findBaselineMaxWeightKgByExerciseId`):** `MAX(ws.weight_kg) GROUP BY we.exercise_id` across active sessions.
    8. **Q8 — Anomaly High-Frequency Window (`P10a` `countRecentActiveSessions`):** `COUNT(*)` with `created_at >= NOW() - interval`, explicitly measuring scan behavior when `workout_sessions` only has `idx_ws_user_date_id_active` and no `(user_id, created_at)` index.
  - Prints actual table counts + full `EXPLAIN (ANALYZE, BUFFERS)` output (planning time, execution time, buffer hits/reads, scan nodes) for every query.
- [ ] **Evidence-Backed `application_docs/03_DATABASE_DESIGN/PERFORMANCE_NOTES.md`:**
  - Records exact environment (Docker PostgreSQL 16 version, hardware/local Docker caveat), exact seeded row counts (`workout_sessions`, `workout_exercises`, `workout_sets`, `personal_records`, `personal_record_history`), and a summary table of all 8 queries (scan node, planning ms, execution ms, shared buffer hits/reads).
  - Includes the real, unmodified `EXPLAIN (ANALYZE, BUFFERS)` snippets (not invented numbers).
  - Provides honest **Index Tuning & Bottleneck Analysis** covering:
    - Whether `pg_trgm` GIN and composite indexes were chosen by the PG16 planner (and why PG may choose Index Scan / Bitmap Heap Scan over GIN for a single heavy user).
    - Concrete assessment of adding `CREATE INDEX idx_ws_user_created_at_active ON workout_sessions (user_id, created_at DESC) WHERE deleted_at IS NULL;` for `Q8` (`countRecentActiveSessions`).
    - Concrete assessment of `Q6` (`findActiveSessionsForExercise` JS aggregation vs. SQL window/aggregate pushdown at scale) and `Q3` (`batchLoadChildren` extra `workout_sessions` join).
    - Explicit note on `P07` millisecond cursor truncation vs. microsecond `TIMESTAMPTZ` when seeding outside the API.
- [ ] **Concurrency Stress Test Suite (`test/concurrency.e2e-spec.ts`) on live PG16:**
  - Uses isolated test UUIDs (distinct from both benchmark users and existing E2E files) and cleans up in `beforeAll`/`afterAll` in strict `ON DELETE RESTRICT` order.
  - Configures a high `rateLimitMax` (e.g., `10000`, matching `test/security.e2e-spec.ts`) so `@nestjs/throttler` does not interfere with concurrency bursts.
  - Covers at least **4 real high-contention scenarios**:
    1. **Cross-order deadlock stress test:** 12 concurrent `POST /api/v1/workouts` for the same `userId` logging two exercises `[Bench, Squat]` in half the requests and `[Squat, Bench]` in the other half with ascending/varied weights → assert **0 errors / 0 deadlocks (`40P01`)**, all 12 return `201`, and final `personal_records` snapshots for both exercises match the exact global maximums across all 12 payloads.
    2. **Idempotency storm:** 12 concurrent `POST /api/v1/workouts` sharing the same `Idempotency-Key` and identical payload → assert all 12 return `201`, exactly **1** `workout_sessions` row, **1** `COMPLETED` `idempotency_keys` row, and consistent PR + anomaly counts.
    3. **Intermediate-weight `DELETE` + `POST` race:** Seed `80 kg` (2nd best) and `100 kg` (current PR); execute `DELETE 100 kg` concurrently with `POST 95 kg` (repeat across multiple isolated users, e.g., 5 iterations, to widen timing overlap) → assert both succeed (`200` & `201`) and final active `MAX_WEIGHT` snapshot is **`95.0000 kg`** (neither stuck on deleted `100 kg` nor wrongly dropped to `80 kg`).
    4. **Concurrent multi-session `DELETE` rebuild:** Seed `80 kg`, `90 kg`, `100 kg` for the same `(userId, exerciseId)`; concurrently soft-delete both `100 kg` and `90 kg` → assert both return `200`, zero deadlocks, and final active `MAX_WEIGHT` snapshot rebuilds cleanly to **`80.0000 kg`** (while all 3 sessions/sets/history remain preserved in DB).
- [ ] **Clean State After Benchmarking:**
  - Run `npm run bench:seed`, run `npm run bench:explain` (capture real output into `PERFORMANCE_NOTES.md`), and then run `npm run bench:cleanup` (or verify all E2E suites pass cleanly without leftover bloat). Report whether the DB was cleaned up afterward.

## 5. Security & Quality Checklist
- [ ] Zero `$queryRawUnsafe`, `$executeRawUnsafe`, raw SQL concatenation, `new RegExp(userInput)`, `eval()`, or `Function()` in `src/`, `test/`, and `scripts/`.
- [ ] Scripts conform to repository ESLint/TypeScript standards (check `scripts/**/*.ts` explicitly with `eslint` and `tsc`).
- [ ] Zero hardcoded production credentials (scripts read `DATABASE_URL` from env/`.env`).
- [ ] All concurrency tests clean up strictly in `ON DELETE RESTRICT` order and restore any spies in `try/finally`.

## 6. Verification Gate (Run & Paste Exact Output)
- `npm run bench:seed`
- `npm run bench:explain`
- `npm run bench:cleanup`
- `npm run lint`
- `npx eslint "scripts/**/*.ts"`
- `npm run typecheck`
- `npm test`
- `npm run test:e2e`
- `npm run build`
- `grep -rnEi "queryRawUnsafe|executeRawUnsafe|new RegExp\(|eval\(|Function\(" src/ test/ scripts/ || echo "(clean - no matches)"`
- `git --no-pager status -u`