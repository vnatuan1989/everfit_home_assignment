# P09: Personal Records Read/Compare Endpoints & Soft Delete Session with Transactional PR Rebuild

- **Phase:** Phase 5 — Personal Records Engine
- **Depends On:** `P08` (`DONE` — `942b430`)
- **Status:** `READY`
- **Target Commit Message:** `feat(personal-records): add PR snapshot/history/compare endpoints and soft delete PR rebuild`

## 1. Objective
Expose the documented Personal Records read endpoints (current PR snapshots, append-only PR progression history, and **Period-Best** time-range comparison) in `PersonalRecordsModule`, and implement **soft delete** for workout sessions in `WorkoutLoggingModule` with transactional PR invalidation and rebuild from remaining active sessions (`deleted_at IS NULL`), keeping `personal_records` consistent under concurrency without deleting `personal_record_history`.

## 2. Reference Context (Read First)
- `@.cursor/rules/00-project-context.mdc`
- `@.cursor/rules/01-nestjs-coding-conventions.mdc`
- `@.cursor/rules/02-database-prisma-postgres.mdc`
- `@.cursor/rules/03-security-hardening.mdc`
- `@.cursor/rules/04-testing-and-quality.mdc`
- `@ai_docs/DECISION_LOG.md` (especially ADRs for PR snapshots, history preservation, soft delete, rebuild, Period-Best compare, and unit conversion)
- `@application_docs/01_REQUIREMENTS/REQUIREMENTS.md` (FR-04 PRs, Period-Best comparison, soft delete)
- `@application_docs/04_API_DESIGN/API_SPECIFICATION.md` (read EXACT routes, HTTP status codes, query/path params, error codes, and response envelopes for PR snapshot, PR history, compare, and `DELETE` session — do NOT guess)
- `@application_docs/03_DATABASE_DESIGN/DATA_DICTIONARY.md`
- `@application_docs/03_DATABASE_DESIGN/INDEX_STRATEGY.md`
- `@prisma/schema.prisma`
- `@prisma/migrations/` (verify exact `CHECK` constraints on `personal_records` for `is_active`, `invalidated_at`, `invalidation_reason`, and `source_set_id`)
- `@src/modules/personal-records/*`
- `@src/modules/workout-logging/*`
- `@src/common/utils/utc-date.util.ts`

## 3. Allowed Files (Strict Scope)
Create or modify ONLY:
- `src/modules/personal-records/*` (controller, DTOs, query/compare services or helpers, repository rebuild methods, unit specs, module imports for `UnitConversionModule` / `ExerciseCatalogModule` if needed)
- `src/modules/workout-logging/*` (soft-delete endpoint in controller, DTOs/params, transactional soft-delete method calling `PersonalRecordsService.rebuildPrsAfterSessionDelete`, and affected unit specs)
- `test/personal-records.e2e-spec.ts` (real PG16 E2E tests covering PR read/history/compare, soft delete rebuild, invalidation, re-activation, rollback, and concurrency)
- `ai_docs/prompts/PROMPT_TRACKER.md` (set `P09` status to `REVIEW` only; do NOT mark `DONE` and do NOT alter prior hashes)

**DO NOT MODIFY:** `prisma/schema.prisma`, `prisma/migrations/*`, `prisma/seed*.ts`, `src/modules/unit-conversion/*`, `src/modules/exercise-catalog/*`, `src/modules/workout-history/*`, `src/config/*`, `src/common/filters/*`, `src/common/utils/utc-date.util.ts`, `Dockerfile`, `docker-compose.yml`, `README.md`, or `application_docs/`.
**Scope Boundary:** Do NOT implement rate limiting, `AnomalyDetectionModule` (`P10`), or 50K+ benchmarks (`P11`).

## 4. Requirements & Acceptance Criteria
- [ ] **Spec-Exact Routes & Contracts (Zero Guessing):**
  - Align every route path, HTTP status code, parameter name, error code, and response envelope strictly to `API_SPECIFICATION.md` (PR current snapshots, PR progression history, Period-Best comparison, and session soft delete) with accurate Swagger decorators.
  - Explicitly summarize the exact routes, status codes, and empty-period / invalidation rules pulled from `API_SPECIFICATION.md` and `prisma/migrations/` in the final report.
- [ ] **PR Snapshot Read Endpoint:**
  - Scope strictly by `userId` (`@IsUUID('4')`) and optional `exerciseId` / `metricType` filters per spec.
  - Return only active snapshots (`is_active = TRUE`) — never return invalidated snapshots as current PRs.
  - Support optional display `unit` conversion (`kg` / `lb`, rejecting unsupported units with `400 UNSUPPORTED_UNIT`) via `UnitConversionService.fromKg`: convert weight-based metrics (`MAX_WEIGHT`, `ESTIMATED_1RM`, `MAX_SET_VOLUME` per spec unit semantics), keep `MAX_REPS` / `MAX_SESSION_REPS` in `reps`.
- [ ] **PR History Endpoint:**
  - Read append-only progression rows from `personal_record_history` scoped by `userId` (and optional `exerciseId` / `metricType` / UTC date filters per spec).
  - Order deterministically (per spec, e.g., `achieved_at DESC, id DESC`), use zero `OFFSET` if cursor-paginated, enforce bounded `limit` capped by `AppConfigService.maxPageLimit`, and apply strict validation on cursor/params/units.
  - Confirm that soft-deleted sessions remain preserved in `personal_record_history` (or align any optional metadata flag strictly to `API_SPECIFICATION.md`).
- [ ] **Period-Best Comparison Endpoint:**
  - Compute **Period-Best** directly from active sessions (`workout_sessions.deleted_at IS NULL`) joined with `workout_exercises` and `workout_sets` (never from `personal_records` snapshots alone, because snapshots only hold the all-time best).
  - Accept strict ISO-8601 UTC or `YYYY-MM-DD` date-only bounds for Period A and Period B using half-open `[startOfUtcDay, nextUtcDayStart)` intervals; reject invalid calendar rollovers and `from > to` with `400`.
  - Reuse the exact `decimal.js` PR calculation helpers from `personal-record-calculator.ts` (`calculateEstimatedOneRepMax`, `calculateSetVolume`, `ROUND_HALF_UP` to 4 decimals, `MAX_SESSION_REPS` summed per session across duplicate `exercise_id` positions).
  - Return each period's best value, achievement date, `delta`, and `deltaPercent` (rounded cleanly via `decimal.js`; handle empty period(s) and zero baseline without `NaN`, `Infinity`, or divide-by-zero errors per `API_SPECIFICATION.md`). Support optional display `unit` conversion (`kg` / `lb`).
- [ ] **Soft Delete Session & Transactional PR Invalidation/Rebuild:**
  - Execute entirely inside ONE `prismaService.$transaction()`:
    1. Lock the target `workout_sessions` row using parameterized `SELECT ... FOR UPDATE` scoped by `id` (and `userId` if required by `API_SPECIFICATION.md`).
    2. Handle missing session or already soft-deleted session (`deleted_at IS NOT NULL`) with the exact HTTP status/error code in `API_SPECIFICATION.md` (and never cross-delete another user's session if ownership param exists).
    3. Update `workout_sessions.deleted_at = NOW()` — do **NOT** physically delete the session, exercises, sets, `personal_record_history`, or `idempotency_keys`.
    4. Collect distinct `exercise_id` values present in the deleted session, **sorted ascending lexicographically** to match `P08` lock ordering and avoid deadlocks against concurrent `POST /api/v1/workouts`.
    5. Lock affected `personal_records` rows (`user_id`, `exercise_id`) `FOR UPDATE` in sorted `(exercise_id ASC, metric_type ASC)` order and only rebuild metrics whose current snapshot `source_session_id = deletedSessionId` (and `is_active = TRUE`).
    6. Rebuild each affected `(user_id, exercise_id, metric_type)` from all remaining active sessions (`ws.deleted_at IS NULL`) using the exact same `P08` metric definitions and tie-break (`value DESC, workout_date ASC, COALESCE(source_set_id, source_session_id) ASC`), including aggregating `MAX_SESSION_REPS` per `(workout_session_id, exercise_id)` across duplicate `exercise_id` positions in a session.
    7. If a replacement active candidate exists: update `personal_records` (`best_value`, `unit`, `source_session_id`, `source_set_id`, `achieved_at`, `is_active = TRUE`, `invalidated_at = NULL`, `invalidation_reason = NULL`, `updated_at = NOW()`). Do **NOT** delete or fabricate duplicate `personal_record_history` rows.
    8. If NO active session remains for that metric: mark `is_active = FALSE`, `invalidated_at = NOW()`, and `invalidation_reason` matching the exact `CHECK` constraint value in `prisma/migrations/`.
- [ ] **Tests (Unit + Real PG16 E2E):**
  - **Unit tests (`src/modules/personal-records/*.spec.ts` and `workout-logging`):**
    - Period-Best `delta` / `deltaPercent` math with `decimal.js` (improvement, regression, unchanged, empty period A/B, zero baseline).
    - Rebuild selection logic for `WEIGHTED` (all 3 metrics) and `BODYWEIGHT` (`MAX_REPS`, `MAX_SESSION_REPS` aggregated across duplicate positions) + tie-break (`achievedAt ASC`, source UUID `ASC`).
    - Snapshot/history unit conversion (`kg` / `lb` vs `reps` unchanged) and invalid `unit` rejection.
    - Soft delete service verifies missing / already-deleted handling and sorted `exerciseId` invocation.
  - **E2E tests (`test/personal-records.e2e-spec.ts`) on live Docker PG16:**
    - PR snapshot & history endpoints return accurate active records, respect filters/limits, convert `kg` ↔ `lb`, keep `reps` metrics in `reps`, and return `400 UNSUPPORTED_UNIT` for invalid units.
    - Period-Best compare returns exact best value, achievement date, `delta`, and `deltaPercent` for two distinct periods, excludes soft-deleted sessions, handles an empty period safely, and rejects `from > to` / invalid dates with `400`.
    - Soft-deleting the **non-PR** session leaves `personal_records` unchanged.
    - Soft-deleting the **current PR** session rebuilds `personal_records` to the second-best active session (for both `WEIGHTED` and `BODYWEIGHT`, including `MAX_SESSION_REPS` across multiple sets/positions), keeps `workout_sessions` / `workout_exercises` / `workout_sets` / `personal_record_history` intact, and hides the deleted session from `GET /api/v1/users/:userId/workouts`.
    - Soft-deleting the **last remaining** active session for an exercise marks `personal_records` as `is_active = FALSE` with `invalidated_at` / `invalidation_reason` set, excludes it from snapshot GET, and logging a new session afterward re-activates it (`is_active = TRUE`, `invalidated_at = NULL`).
    - Tie-break rebuild: when two active sessions tie on weight and the earlier one is deleted, snapshot moves cleanly to the remaining tied session.
    - Rollback: forcing an error inside PR rebuild rolls back `workout_sessions.deleted_at` (session remains active and `personal_records` unchanged), with `mockRestore()` inside `try/finally`.
    - Concurrency (PG16): concurrent `DELETE` on the same session and concurrent `DELETE` + `POST /api/v1/workouts` for the same `(user_id, exercise_id)` complete without deadlocks and leave `personal_records` consistent with active sessions.
    - Clean up all test rows in `beforeAll` and `afterAll` in child-to-parent order respecting `ON DELETE RESTRICT`.

## 5. Security Checklist
- [ ] Zero `$queryRawUnsafe`, `$executeRawUnsafe`, raw SQL concatenation, or `new RegExp(userInput)`.
- [ ] Every read/compare/delete query uses parameterized `Prisma.sql` or typed Prisma filters and scopes by `user_id` (and `deleted_at IS NULL` on active reads).
- [ ] Verify `userId` ownership check on `DELETE` matches `API_SPECIFICATION.md` so one user cannot soft-delete another user's session when scoped.
- [ ] Strict UUID, date-range, cursor, unit, and `limit` cap (`maxPageLimit`) validation; zero `OFFSET` if cursor-paginated.
- [ ] Zero internal DB errors or stack traces leaked in HTTP responses.

## 6. Verification Gate (Run & Paste Exact Output)
- `npm run lint`
- `npm run typecheck`
- `npm test`
- `npm run test:e2e`
- `npm run build`
- `grep -rnEi "queryRawUnsafe|executeRawUnsafe|new RegExp\(|eval\(|Function\(" src/ test/ || echo "(clean - no matches)"`
- `git status -u`