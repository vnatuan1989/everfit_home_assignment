# P08: PersonalRecordsModule — PR Domain Calculator, Atomic Conditional Upsert & History in Write Transaction

- **Phase:** Phase 5 — Personal Records Engine
- **Depends On:** `P07` (`DONE`)
- **Status:** `READY`
- **Target Commit Message:** `feat(personal-records): add PR calculator and atomic conditional upsert inside workout write tx`

## 1. Objective
Implement `PersonalRecordsModule` with a pure, `decimal.js`-backed PR domain calculator (covering `WEIGHTED` and `BODYWEIGHT` exercises and deterministic tie-breaking per the approved design docs), and integrate atomic, concurrency-safe PR snapshot upserts (`personal_records`) plus PR history inserts (`personal_record_history`) inside the existing `POST /api/v1/workouts` write `$transaction()`, populating `newPersonalRecords` in the response and inside stored `idempotency_keys` payloads.

## 2. Reference Context (Read First)
- `@.cursor/rules/00-project-context.mdc`
- `@.cursor/rules/01-nestjs-coding-conventions.mdc`
- `@.cursor/rules/02-database-prisma-postgres.mdc`
- `@.cursor/rules/03-security-hardening.mdc`
- `@.cursor/rules/04-testing-and-quality.mdc`
- `@ai_docs/DECISION_LOG.md` (all ADRs governing PR metrics, tie-breaks, snapshots, history, and transaction boundaries)
- `@application_docs/` (read the exact PR business rules, API contract for `POST /api/v1/workouts` `newPersonalRecords`, and data dictionary for `personal_records` & `personal_record_history` — do NOT guess column names, metric definitions, or tie-break order)
- `@prisma/schema.prisma`
- `@prisma/migrations/` (check `CHECK` constraints, unique indexes, and foreign keys on `personal_records` and `personal_record_history`)
- `@src/modules/workout-logging/workout-logging.service.ts`

## 3. Allowed Files (Strict Scope)
Create or modify ONLY:
- `src/modules/personal-records/*` (module, domain calculator, repository/service, types, mappers, constants, unit specs)
- `src/modules/workout-logging/*` (module import, service/transaction integration to invoke PR evaluation inside `$transaction()`, response mapping for `newPersonalRecords`, and affected unit specs)
- `src/app.module.ts` (register `PersonalRecordsModule`)
- `test/pr-engine.e2e-spec.ts` (real PG16 E2E tests for PR creation, upgrade, non-PR, tie-breaks, idempotency replay, rollback, and concurrent writes)
- `test/workout-logging.e2e-spec.ts` (ONLY if existing assertions or `afterAll` cleanup need updates because `personal_records` / `personal_record_history` rows are now created with `ON DELETE RESTRICT` FKs)
- `test/idempotency.e2e-spec.ts` (ONLY if `afterAll` cleanup needs to delete PR rows first due to `ON DELETE RESTRICT` FKs)
- `ai_docs/prompts/PROMPT_TRACKER.md` (set `P08` status to `REVIEW` only; do NOT mark `DONE` and do NOT alter prior hashes)

**DO NOT MODIFY:** `prisma/schema.prisma`, `prisma/migrations/*`, `prisma/seed*.ts`, `src/modules/unit-conversion/*`, `src/modules/exercise-catalog/*`, `src/modules/workout-history/*`, `src/config/*`, `src/common/filters/*`, `Dockerfile`, `docker-compose.yml`, `README.md`, or `application_docs/`.
**Scope Boundary:** Do NOT implement PR read/compare endpoints (`GET .../personal-records`, `GET .../history`, Period-Best) or soft delete (`DELETE /api/v1/workouts/:id`) in `P08` — those belong strictly to `P09`.

## 4. Requirements & Acceptance Criteria
- [ ] **Spec-Exact PR Rules (Zero Guessing):**
  - Read `prisma/schema.prisma`, `DECISION_LOG.md`, and `application_docs/` first and align every column name, enum/metric type, tie-break rule, backdated-workout behavior, and `newPersonalRecords` DTO field strictly to the documented schema and spec.
  - Explicitly document in the final summary which metric(s), tie-break order, and multiple-sets-in-one-session rule were applied from the docs.
- [ ] **Pure Domain Calculator (Weighted + Bodyweight):**
  - Separate pure calculation/comparison logic from Prisma/NestJS I/O so it is cleanly unit-testable.
  - Use `decimal.js` (never raw JS floating-point arithmetic) for all weight/volume/1RM comparisons and preserve exact precision consistent with `weight_kg` (`DECIMAL` in PostgreSQL).
  - Handle `WEIGHTED` and `BODYWEIGHT` exercises according to `exercise_type_snapshot` (never mix metrics across types).
  - Handle duplicate `exercise_id` entries across multiple `position`s in the same workout session as well as multiple sets per exercise, picking candidate PRs deterministically per documented rules.
  - Implement strict deterministic tie-breaking (matching the approved docs — e.g., primary metric, secondary tie-break fields, and stable ordering across equal sets).
- [ ] **Atomic, Race-Safe & Deadlock-Free Persistence Inside Write Transaction:**
  - Execute PR evaluation and writes **inside the same `prismaService.$transaction()`** as `workout_sessions`, `workout_exercises`, `workout_sets`, and `idempotency_keys` (`tx: Prisma.TransactionClient`).
  - Process unique `exercise_id` keys in **sorted ascending lexicographical order** before issuing row writes/locks so concurrent sessions containing overlapping exercises (e.g., `[Bench, Squat]` vs `[Squat, Bench]`) do not deadlock.
  - Avoid naive read-then-write (`findUnique` -> JS compare -> `update`) under `READ COMMITTED`. Use an **atomic conditional upsert** via parameterized `Prisma.sql` (`INSERT INTO personal_records ... ON CONFLICT (...) DO UPDATE SET ... WHERE <strictly beats existing row> RETURNING ...`) — or document clearly if locking (`SELECT ... FOR UPDATE`) is strictly required by a documented rule (e.g., backdated history evaluation).
  - Only append to `personal_record_history` when the approved rule dictates a new PR was achieved, referencing the real `workout_session_id` / `workout_exercise_id` / `workout_set_id` rows created in that transaction.
  - Keep `personal_records` and `personal_record_history` consistent with the `ON DELETE RESTRICT` FKs and `CHECK` constraints from `P03`.
- [ ] **Response & Idempotency Integration:**
  - Populate `newPersonalRecords` on `POST /api/v1/workouts` (`201`) with the exact response shape defined in `API_SPECIFICATION.md` (empty `[]` when no new PR is set).
  - Ensure `newPersonalRecords` is included in the response payload persisted into `idempotency_keys` inside the same transaction, so replaying the same `Idempotency-Key` returns the exact original `newPersonalRecords` (`X-Idempotency-Replay: true`) without creating duplicate `personal_record_history` rows.
  - Ensure any failure during PR upsert/history insert rolls back the entire workout session, exercises, sets, idempotency key, and PR writes.
- [ ] **Tests (Unit + Real PG16 E2E):**
  - **Unit tests (`src/modules/personal-records/*.spec.ts`):**
    - First PR for `WEIGHTED` and `BODYWEIGHT` exercises.
    - Strictly better vs equal vs worse set comparisons (`decimal.js` precision edge cases, e.g., `100.0001` vs `100.0000`, `lb`-converted `weight_kg`).
    - Tie-break rules matching the approved spec.
    - Multiple sets and duplicate `exercise_id` across positions in one session.
    - Empty/non-matching cases returning no PRs.
  - **E2E tests (`test/pr-engine.e2e-spec.ts`) on live Docker PG16:**
    - First `WEIGHTED` and `BODYWEIGHT` session creates `personal_records` snapshot + `personal_record_history` entry and returns non-empty `newPersonalRecords`.
    - Subsequent worse/equal session leaves `personal_records` unchanged, adds no duplicate PR history row (unless spec says otherwise), and returns `newPersonalRecords: []`.
    - Subsequent better session upgrades `personal_records`, appends a new `personal_record_history` row (preserving prior history), and returns the new PR.
    - Tie-break and `lb` unit normalization (`220.4623 lb` / `100 kg` equivalence) verified against PostgreSQL.
    - **Idempotency replay:** repeating `POST /api/v1/workouts` with the same `Idempotency-Key` returns `201` + `X-Idempotency-Replay: true` with identical `newPersonalRecords` and zero duplicate `personal_record_history` rows.
    - **Rollback:** forcing an error during PR persistence rolls back `workout_sessions`, `workout_exercises`, `workout_sets`, `idempotency_keys`, `personal_records`, and `personal_record_history` (zero orphan rows), with `mockRestore()` inside `try/finally`.
    - **Concurrency (real PG16):** firing parallel `POST /api/v1/workouts` requests for the same `(user_id, exercise_id)` with competing weights (including a lower weight finishing alongside a higher weight, and 2 sessions with reversed exercise orders `[A, B]` vs `[B, A]`) finishes with zero deadlocks and guarantees `personal_records` reflects the highest valid candidate (never overwritten by a lower concurrent write).
    - Clean up all test rows in `beforeAll` and `afterAll` in child-to-parent order respecting `ON DELETE RESTRICT` (`personal_record_history` & `personal_records` & `idempotency_keys` before `workout_sets`, `workout_exercises`, `workout_sessions`).

## 5. Security Checklist
- [ ] Zero `$queryRawUnsafe`, `$executeRawUnsafe`, raw SQL concatenation, or `new RegExp(userInput)`.
- [ ] All conditional upserts / raw SQL use parameterized `Prisma.sql` tagged templates exclusively.
- [ ] Every PR query and mutation is scoped by `user_id` and `exercise_id`.
- [ ] Zero floating-point drift on weight comparisons (`decimal.js` / PostgreSQL `NUMERIC`).
- [ ] Zero internal DB errors or stack traces leaked in HTTP responses.

## 6. Verification Gate (Run & Paste Exact Output)
- `npm run lint`
- `npm run typecheck`
- `npm test`
- `npm run test:e2e`
- `npm run build`
- `grep -rnEi "queryRawUnsafe|executeRawUnsafe|new RegExp\(|eval\(|Function\(" src/ test/ || echo "(clean - no matches)"`
- `git status -u`