# AI Workflow & Critical Evaluation

## 1. AI Tools and Responsibilities

AI tools were used as engineering assistants throughout the assignment.

| Tool | Purpose |
|---|---|
| ChatGPT | Requirement analysis, business-rule clarification, architecture and database design, trade-off analysis, test planning, debugging support, and documentation |
| Cursor | Focused code generation, implementation assistance, refactoring, and automated test authoring within scoped prompts |
| Gemini | Prompt scoping (`P00`–`P07`), code & security review, verification-gate auditing, cross-module debugging support (`P1012`), and interview/verification documentation |
| Git | Version control and tracking iterative development |
| Docker | Local PostgreSQL 16 environment, non-root production-mode container builds, and integration testing |

AI-generated outputs were treated as proposals. Architectural, security, and business decisions were reviewed and verified before acceptance.

## 2. Critical Evaluation of AI Suggestions

The examples below cover both **rejected AI/tooling suggestions** and **wrong or suboptimal AI-generated outputs** caught during design, code review, and runtime testing.

| Example | Phase | Category | Summary |
|---|---|---|---|
| 1. Unrestricted custom exercise input | Design | Rejected suggestion | Replaced with a controlled catalog + name snapshot |
| 2. Calculating PR on demand | Design | Rejected suggestion | Replaced with `personal_records` + `personal_record_history` |
| 3. Missing deletion strategy | Design | Design gap corrected | Adopted soft delete + transactional PR invalidation/rebuild |
| 4. Redundant FK & schema-to-migration drift | `P03` | Wrong/suboptimal output | Removed extra FK and aligned `map:` constraint names |
| 5. Uppercase UUID lookup & suppressed error codes | `P05`–`P06` | Wrong/suboptimal output | Normalized UUID casing and passed through validated `4xx` codes |
| 6. Cross-module env mismatch (`P1012` on local dev) | `P01`–`P02` | Integration bug caught | Injected `AppConfigService.databaseUrl` into `PrismaService` |
| 7. `npm audit fix --force` & persisted `FAILED` keys | `P02`–`P06` | Rejected suggestions | Avoided breaking Prisma 6 CLI; rolled back failed idempotency writes |
| 8. Uppercase UUID mismatch in PR read/compare APIs | `P09` | Wrong AI output fixed | Lowercased `userId`/`exerciseId` before strict JS matching |
| 9. Uppercase `sessionId` silent PR corruption on soft delete | `P09` | Wrong AI output fixed | Prevented skipped PR rebuild after PostgreSQL soft-deleted the session |
| 10. Redundant rebuild queries, unscoped invalidation & silent fallback | `P09` | Suboptimal/risky AI output fixed | Cached rebuild queries, added `userId` scope, threw on unknown `exerciseType` |
| 11. In-memory baseline scan & app-clock anomaly window | `P10a` | Suboptimal/risky AI output fixed | Pushed `MAX(weight_kg)` to PG16 & switched window to DB `NOW()` |
| 12. Missing `tsconfig.build.json` exclude for `scripts/` | `P11` | Incomplete AI suggestion caught | Excluded `scripts` from build config to keep `dist/main.js` layout intact |
| 13. Concurrent soft-delete `40P01` deadlock (`FOR UPDATE` vs FK) | `P11` | Wrong AI output (from `P09`) fixed | Reordered locks (PRs before session), used `FOR NO KEY UPDATE` + `deleted_at` re-check |

### Example 1: Unrestricted Custom Exercise Input (Rejected Suggestion)

**Initial AI suggestion**

Allow users to enter custom exercise names in addition to selecting exercises from a predefined catalog.

**Developer's challenge**

Unrestricted exercise names can create inconsistent records. The same exercise may be stored under different names, resulting in fragmented statistics, unreliable PR calculations, and difficulties managing exercises across coaches and clients.

**Final decision**

Use a Controlled Exercise Catalog. Workout exercises must reference an existing `exercise_id` (or exact catalog `exerciseCode`/`exerciseName` resolved against active entries). Custom exercise creation by clients is outside the initial scope.

An exercise name snapshot (`exercise_name_snapshot`) and type snapshot (`exercise_type_snapshot`) are also stored to preserve historical display information when catalog names change.

**Impact**

Improved data consistency, reliable exercise aggregation, and better future support for coach-managed exercise catalogs.

### Example 2: Calculating PR on Demand (Rejected Suggestion)

**Initial AI suggestion**

Calculate Personal Records directly from workout set records whenever a PR is requested, without maintaining dedicated PR tables.

**Developer's challenge**

Repeatedly aggregating workout records for frequently accessed PR queries is not the preferred read strategy. The system also needs to preserve PR progression and efficiently recover the current PR when its source workout is deleted.

**Final decision**

Maintain two dedicated tables:

- `personal_records`: stores the current best PR snapshot.
- `personal_record_history`: stores historical PR achievements.

The current snapshot is updated transactionally when a new PR is achieved.

**Impact**

Reduced repeated aggregation for PR reads, improved query efficiency, and support for historical PR tracking.

### Example 3: Soft Delete and Data Integrity (Design Gap Corrected)

**Initial design gap**

Workout deletion behavior had not been fully defined.

**Developer's challenge**

Physical deletion can remove historical workout information and leave derived PR data inconsistent.

**Final decision**

Use soft deletion (`deleted_at`) for workout sessions. Keep their exercises and sets, preserve PR history, and invalidate or recalculate the current PR snapshot when its source session is deleted.

**Impact**

Improved data traceability and consistency between workout records and derived PR data.

### Example 4: Redundant Foreign Key and Schema-to-Migration Drift (`P03`)

**Initial AI output**

During database schema implementation (`P03`), Cursor generated a custom SQL migration (`migration.sql`) that contained:

- A single-column foreign key `fk_workout_sets_workout_exercise_id` on `workout_sets(workout_exercise_id)` alongside the composite foreign key `fk_set_exercise_session` on `workout_sets(workout_exercise_id, workout_session_id) -> workout_exercises(id, workout_session_id)`, even though `fk_workout_sets_workout_exercise_id` did not exist in `prisma/schema.prisma`.
- Custom `fk_...` and `pk_...` constraint names in `migration.sql` while 8 single-column foreign keys and all 10 primary keys in `prisma/schema.prisma` omitted explicit `map:` attributes, causing Prisma to expect default `<table>_<column>_fkey` and `<table>_pkey` names instead.

**Developer's challenge**

Because both `workout_exercise_id` and `workout_session_id` are `NOT NULL`, PostgreSQL enforces the composite foreign key `fk_set_exercise_session` (under default `MATCH SIMPLE` semantics), guaranteeing both existence and same-session ownership. Adding a separate single-column FK on `workout_exercise_id` is redundant, and leaving constraint names unmapped creates a silent mismatch between the Prisma datamodel and the deployed SQL schema.

**Potential issues if kept as originally generated**

1. **False schema drift and risky future migrations:** Running `prisma migrate diff` or `prisma migrate dev` treats the unmapped FKs, PKs, and extra FK as drift and can generate spurious `DROP CONSTRAINT` / `ADD CONSTRAINT` statements. On larger tables (such as `workout_sets`), re-adding foreign keys triggers extra locks and full-table validation scans.
2. **Unnecessary write overhead:** Every bulk insert or update into `workout_sets` would execute an extra referential integrity check for `fk_workout_sets_workout_exercise_id` without adding any data integrity guarantee beyond `fk_set_exercise_session`.
3. **Inconsistent diagnostics and maintenance friction:** Database errors and constraint logs would expose different constraint names than what the Prisma schema implies, increasing the chance of misreading migration diffs or writing inaccurate constraint-error mappings.

**Final decision & update (how it was fixed and prevented)**

1. **Removed the redundant FK:** Deleted `fk_workout_sets_workout_exercise_id` from `migration.sql`, leaving `fk_set_exercise_session` (composite FK, `ON DELETE RESTRICT ON UPDATE RESTRICT`) as the authoritative relationship from `workout_sets` to `workout_exercises` (14 verified `RESTRICT` foreign keys total in PostgreSQL).
2. **Aligned constraint naming explicitly:** Added explicit `map: "fk_..."` attributes on the 8 unmapped single-column foreign keys (`exercise_muscle_groups`, `workout_exercises`, `personal_records`, `personal_record_history`, `idempotency_keys`, and `workout_anomalies`) and explicit `map: "pk_<table>"` attributes on all 10 primary keys in `prisma/schema.prisma` to match `migration.sql`.
3. **Added cross-check and deployment safeguards:** Cross-checked `prisma/schema.prisma` against `migration.sql` using `prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script`, verified actual `pg_constraint` definitions and `confdeltype = 'r'` directly inside PostgreSQL 16 after applying the migration, and standardized on `prisma migrate deploy` (rather than `prisma migrate dev`) so SQL-only `CHECK` constraints, partial indexes, and `pg_trgm` GIN indexes are preserved.

**Impact**

Eliminated redundant FK validation on `workout_sets` writes, kept Prisma metadata aligned with PostgreSQL constraint names, and reduced the risk of noisy drift or unintended constraint churn in future migrations.

### Example 5: Uppercase UUID Lookup Bug and Suppressed Custom Error Codes (`P05` → `P06`)

**Initial AI output**

During code review of `P05` (`d1541a1`):

1. `WorkoutLoggingService.lookupCatalog` built `catalogById` using PostgreSQL's lowercase UUIDs (`exercise.id`) and queried the `Map` with the raw `exercise.exerciseId`. Because `@IsUUID('4')` accepts uppercase UUIDs, sending an uppercase `exerciseId` would miss the `Map` lookup and fail with a false `422`.
2. `GlobalExceptionFilter.parseClientException` always overwrote the response `code` via `resolveClientErrorCode(statusCode)` and ignored `responseBody.code`. As a result, domain error codes (`EXERCISE_NOT_FOUND_OR_INACTIVE`, `UNSUPPORTED_UNIT`, `INVALID_EXERCISE_WEIGHT`, `IDEMPOTENCY_KEY_*`) were stripped. HTTP `503` also mapped to `INTERNAL_SERVER_ERROR`, and `>= 500` errors were not logged server-side.
3. Minor review items: `normalizeSupportedUnit` called `unitConversionService.toKg(0, normalizedUnit)` as a membership hack, and `test/workout-logging.e2e-spec.ts` restored `transactionSpy` outside a `try/finally` block. (Earlier in `P04`, `findActiveByIds` also risked truncating results behind `maxPageLimit` and lacked UUID validation; that was fixed in `P05` with UUID filtering and `take: uniqueIds.length`.)

**How it was fixed (in `P06`)**

1. Normalized `exerciseId` with `.toLowerCase()` when building `catalogById` keys and looking up entries, covered by both unit and real PG16 E2E tests using uppercase UUIDs.
2. Updated `GlobalExceptionFilter` to pass through `4xx` `responseBody.code` values only when they match `/^[A-Z0-9_]{1,64}$/` (rejecting malformed/injection strings), map `503` to `SERVICE_UNAVAILABLE`, and log `statusCode >= 500` server-side via Nest `Logger.error` with `requestId` and `path` without leaking stack traces or raw DB messages in HTTP responses.
3. Replaced the `toKg(0, ...)` check with `!this.unitConversionService.getSupportedUnits().includes(normalizedUnit)` and wrapped `transactionSpy.mockRestore()` in `try/finally`.

**Impact**

Prevented false `422` rejections on valid uppercase UUIDs, restored machine-readable API error codes with allowlist validation, improved `5xx` observability, and removed a fragile unit-check workaround.

### Example 6: Cross-Module Env Validation Bug (`P1012` on Local `npm run start:dev`)

**What AI generated (across `P01` and `P02`)**

- `src/config/env.validation.ts` transformed `.env` keys to camelCase using `@Expose({ name: 'DATABASE_URL' })` together with `plainToInstance(..., { excludeExtraneousValues: true })`.
- `src/infrastructure/prisma/prisma.service.ts` extended `PrismaClient` with no constructor, implicitly expecting `process.env.DATABASE_URL` to exist at runtime for `prisma/schema.prisma` (`url = env("DATABASE_URL")`).

**Why it escaped initial checks**

- `docker-compose.yml` injected `DATABASE_URL` directly into the container environment.
- E2E tests called `applyTestEnv()`, setting `process.env.DATABASE_URL` before bootstrapping NestJS.
- When running `npm run start:dev` locally (relying solely on `.env` via `@nestjs/config`), startup failed with `PrismaClientInitializationError` (`P1012`: `Environment variable not found: DATABASE_URL` at `schema.prisma:7`) because the validated config object returned to `@nestjs/config` only retained `databaseUrl` and dropped `DATABASE_URL`.

**How it was debugged and fixed**

1. Verified `.env` syntax, confirmed no UTF-8 BOM (`4e 4f 44 45`), and confirmed `DATABASE_URL` was truly unset in the shell.
2. Confirmed inline `DATABASE_URL=... npm run start:dev` booted cleanly, isolating the fault to the `@nestjs/config` → `PrismaService` handoff rather than Docker, PostgreSQL, or `schema.prisma`.
3. Injected the `@Global()` `AppConfigService` into `PrismaService` and passed `super({ datasourceUrl: appConfigService.databaseUrl })` explicitly—keeping `excludeExtraneousValues: true` intact and maintaining `AppConfigService` as the single validated source of truth.
4. Verified `npm run start:dev` started cleanly without `P1012` and mapped all 5 routes (`/health`, `/api/v1/health`, `/api/v1/exercises`, `/api/v1/muscle-groups`, `POST /api/v1/workouts`).

**Trade-off / takeaway**

Removes implicit runtime coupling between `PrismaClient` and `process.env`. Standalone Prisma CLI commands (`npx prisma migrate deploy`, `npm run db:seed`) still read `.env` or shell environment directly. Full verification-gate re-run and dedicated commit (`fix(prisma): ...`) are tracked separately from `P06`.

### Example 7: Rejecting `npm audit fix --force` and Persisted `FAILED` Idempotency Rows

**Initial AI / tooling suggestions**

1. During `P02`/`P04`, `npm audit` reported 4 High advisories (traced to CLI-only `@prisma/config` transitive dependencies: `deepmerge-ts` and `effect`) and suggested running `npm audit fix --force`.
2. In generic idempotency implementations, AI assistants often suggest persisting a `'FAILED'` row inside `idempotency_keys` when workout creation throws.

**Why they were rejected**

1. Running `npm audit fix --force` would force breaking dependency/major-version changes around Prisma 6 CLI for advisories not executed in the runtime API path (`npm audit --omit=dev` analysis traced them to CLI-only tooling).
2. Persisting `'FAILED'` rows outside the workout transaction risks leaving dangling idempotency records or blocking legitimate retries after transient DB errors. Under PostgreSQL `READ COMMITTED`, running `INSERT ... ON CONFLICT (user_id, idempotency_key) DO NOTHING`, creating the workout, and updating to `'COMPLETED'` inside **one `$transaction()`** ensures any failure automatically rolls back both the session and the `PROCESSING` row (verified on PG16 with rollback/retry and 8-way concurrent `Promise.all` tests in `P06`).

**Impact**

Preserved a stable Prisma 6 toolchain without blind force-upgrades and ensured clean retry semantics with zero dangling `PROCESSING`/`FAILED` idempotency keys.

### Example 8: Uppercase UUID Mismatch in PR Read & Compare Endpoints (`P09`)

**Wrong code generated by Cursor**

In `src/modules/personal-records/personal-records-query.service.ts`:

- `comparePeriods` passed raw `query.exerciseId` into `calculateBestCandidateForMetric(...)`, which checks `candidate.exerciseId === exerciseId` using case-sensitive equality in JavaScript.
- `resolveSnapshotExerciseId` compared `query.exerciseId !== catalogExercise.id` directly without normalizing case.

**Real-world runtime impact identified**

`@IsUUID('4')` accepts uppercase UUIDs (`A-F`), while PostgreSQL compares UUIDs case-insensitively and returns lowercase UUIDs. A client sending a valid uppercase `exerciseId` would silently receive `null` for both periods on `GET /api/v1/users/:userId/personal-records/compare` even when active sessions exist, and empty `records: null` on `GET /api/v1/users/:userId/personal-records?exerciseId=<UPPER>&exerciseCode=<CODE>`.

**Fix applied to AI-generated code**

Normalized `userId` and `exerciseId` with `.toLowerCase()` (`normalizedUserId`, `normalizedExerciseId`) across `findSnapshots`, `findHistory`, `comparePeriods`, and `resolveSnapshotExerciseId` (confirmed in `personal-records-query.service.ts`).

### Example 9: Silent PR Snapshot Corruption on Soft Delete with Uppercase `sessionId` (`P09`)

**Wrong code generated by Cursor**

In `src/modules/personal-records/personal-records.service.ts`, `rebuildPrsAfterSessionDelete` checked `lockedRecord.sourceSessionId !== params.sessionId` strictly in JavaScript, while `lockSessionForUpdate`, `softDeleteSession`, and `invalidateHistoryForSession` executed UUID comparisons in PostgreSQL (case-insensitive).

**Real-world runtime impact identified**

Calling `DELETE /api/v1/workouts/:sessionId` with an uppercase `sessionId` would soft-delete the workout session and mark its `personal_record_history` rows invalidated in PostgreSQL, yet skip every locked `personal_records` row in JS, return `recomputedPersonalRecords: []`, and leave current PR snapshots pointing to a soft-deleted session—causing silent data inconsistency between workout records and derived PRs.

**Fix applied to AI-generated code**

Normalized `sessionId` and `userId` to lowercase in the soft-delete rebuild flow and added a regression unit test (`rebuilds when invoked with an uppercase sessionId`) in `src/modules/personal-records/personal-records.service.spec.ts`. Verified with unit tests and live PG16 E2E regression (`DELETE /api/v1/workouts/${sessionId.toUpperCase()}`), committed in `adefd29`.

### Example 10: Redundant Rebuild Queries, Missing `userId` Scope, and Silent `exerciseType` Fallback (`P09`)

**Wrong code generated by Cursor**

1. In `src/modules/personal-records/personal-records.service.ts`, `rebuildPrsAfterSessionDelete` called `findActiveSessionsForExercise` inside `for (const lockedRecord of lockedRecords)`.
2. In `src/modules/personal-records/personal-records.repository.ts`, `invalidateHistoryForSession` filtered only by `sourceSessionId` without `userId`.
3. `toExerciseType` in both `personal-records.service.ts` and `personal-records-query.service.ts` used `value === 'BODYWEIGHT' ? 'BODYWEIGHT' : 'WEIGHTED'`.

**Real-world runtime impact identified**

1. Rebuilding a `WEIGHTED` exercise (`MAX_WEIGHT`, `MAX_SET_VOLUME`, `ESTIMATED_1RM`) executed up to 3 identical queries loading full session, exercise, and set trees while holding `FOR UPDATE` locks inside an open transaction, increasing lock duration and contention under concurrent writes.
2. Leaving `userId` out of `invalidateHistoryForSession` weakens tenant/user scoping if that repository mutation is reused from another path.
3. Coercing any unexpected `exercise_type_snapshot` value to `'WEIGHTED'` silently applies weighted PR formulas instead of failing loudly if additional exercise types are introduced later.

**Fix applied to AI-generated code**

1. Added a per-call `Map<string, SessionPrEvaluationInput[]>` cache (`remainingSessionsByExerciseId`) inside `rebuildPrsAfterSessionDelete` so PostgreSQL is queried once per `exerciseId` (verified via `toHaveBeenCalledTimes(1)` in `personal-records.service.spec.ts`).
2. Added `userId` to `invalidateHistoryForSession` (`personal-records.repository.ts`) and updated its callers and unit assertions.
3. Replaced the ternary fallback in both `personal-records.service.ts` and `personal-records-query.service.ts` with explicit `if (value === 'WEIGHTED' || value === 'BODYWEIGHT')` guards that throw an `Error` on unknown values.

### Example 11: In-Memory Baseline Scan Inside Write Transaction & App-Clock Drift (`P10` → `P10a`)

**Wrong / suboptimal code generated by Cursor**

1. In `src/modules/anomaly-detection/anomaly-detection.repository.ts`, `findBaselineMaxWeightKgByExerciseId` called `tx.workoutSet.findMany(...)` to fetch **every historical set** for `(userId, exerciseIds)` into Node.js memory and iterated with `Decimal` in JavaScript just to compute `MAX(weight_kg)`.
2. In `src/modules/anomaly-detection/anomaly-detection.service.ts` and `anomaly-detection.repository.ts`, `countRecentActiveSessions` computed the 60-minute `HIGH_FREQUENCY_LOGGING` cutoff using Node.js `new Date(Date.now() - HIGH_FREQUENCY_WINDOW_MS)` and compared it against PostgreSQL `created_at` (`DEFAULT NOW()`).

**Real-world harm if left unfixed**

1. Because `evaluateAndPersistSessionAnomalies` executes **inside the open `POST /api/v1/workouts` `$transaction()`** right after `personal_records` upserts, pulling all historical `workout_sets` into Node.js memory on every write inflates RAM and network transfer as user history grows (e.g., 50K+ sets), prolongs transaction duration, and holds row locks on `personal_records`, `workout_sessions`, and `idempotency_keys` longer—amplifying lock contention and write latency under concurrency.
2. Comparing an application-server timestamp (`Date.now()`) against a database-generated `created_at` (`NOW()`) introduces clock-skew sensitivity across containers or hosts, which can silently drop valid `HIGH_FREQUENCY_LOGGING` flags or trigger false positives near the 60-minute boundary.

**Fix applied to AI-generated code (`P10a`)**

1. Replaced `tx.workoutSet.findMany(...)` and the JS loop with a single parameterized `tx.$queryRaw` (`Prisma.sql` + `Prisma.join`) pushing `MAX(ws.weight_kg) ... GROUP BY we.exercise_id` down to PostgreSQL—joining on the composite key `(we.id = ws.workout_exercise_id AND we.workout_session_id = ws.workout_session_id)`, scoping by `s.user_id`, `s.deleted_at IS NULL`, and `s.id <> excludeSessionId`, and deduplicating/lowercasing `exerciseIds`.
2. Refactored `countRecentActiveSessions` to accept a validated positive integer `windowMs` (`HIGH_FREQUENCY_WINDOW_MS`) and filter directly using PostgreSQL's own clock: `created_at >= NOW() - (${windowMs}::double precision * INTERVAL '1 millisecond')`.
3. Added 6 focused unit tests in `src/modules/anomaly-detection/anomaly-detection.repository.spec.ts` and live PG16 E2E regressions in `test/security.e2e-spec.ts` (verifying uppercase `exerciseId` baseline matching and soft-deleted higher-weight baseline exclusion).

**Benefit / impact after fixing**

1. Reduced DB-to-app transfer from unbounded historical sets to at most **1 aggregated row per exercise**, cutting Node.js memory overhead and shortening write-transaction lock hold times while preserving `Decimal` (`toFixed(4)`) precision and parameterized SQL safety.
2. Eliminated app-vs-DB clock drift by anchoring the sliding window to PostgreSQL's authoritative `NOW()` clock (verified at `23` unit suites / `100` tests and `7` E2E suites / `51` tests, committed in `bb18495`).

### Example 12: Incomplete `tsconfig.json` Proposal Threatening Production Build Layout (`P11`)

**Suboptimal / incomplete suggestion generated by Cursor**

When `npx eslint "scripts/**/*.ts"` failed because `scripts/` was outside `tsconfig.json`, Cursor proposed a "Recommended" fix to add `"scripts/**/*.ts"` to `tsconfig.json` `include` only, without mentioning `tsconfig.build.json`.

**Real-world harm if accepted blindly**

Because `tsconfig.build.json` extends `tsconfig.json` and previously excluded only `["node_modules", "test", "dist", "**/*spec.ts"]`, adding `"scripts/**/*.ts"` alone causes `nest build` to compile `scripts/` alongside `src/`. TypeScript shifts the inferred `rootDir` up to the repository root, moving the entry point from `dist/main.js` to `dist/src/main.js`, which breaks `Dockerfile` / `npm run start:prod` and emits benchmark scripts into the production build.

**Fix applied**

Approved a scoped config update: added `"scripts/**/*.ts"` to `tsconfig.json` `include`, explicitly added `"scripts"` to `tsconfig.build.json` `exclude`, and verified `ls -la dist/` after `npm run build` to confirm `dist/main.js` remained at the root of `dist/` with no `scripts/` output emitted.

**Benefit / impact after fixing**

All benchmark scripts pass strict ESLint and `tsc --noEmit` checks without altering the production build artifact structure or breaking the container runtime entrypoint.

### Example 13: Real PostgreSQL `40P01` Deadlock on Concurrent Multi-Session Soft Deletes (`P09` → `P11`)

**Wrong code generated by Cursor (introduced in `P09`)**

In `src/modules/workout-logging/workout-logging.service.ts` and `src/modules/personal-records/personal-records.repository.ts`, `DELETE /api/v1/workouts/:sessionId` locked rows in this order:

1. `SELECT ... FROM workout_sessions WHERE id = $sessionId FOR UPDATE`
2. `UPDATE workout_sessions SET deleted_at = ...`
3. `SELECT ... FROM personal_records ... ORDER BY exercise_id ASC, metric_type ASC FOR UPDATE`
4. Rebuild PR snapshots by updating `personal_records.source_session_id` to a remaining active session.

**Real-world harm reproduced under concurrency (`P11`)**

The `P11` concurrency stress suite (`test/concurrency.e2e-spec.ts`) reproduced a real PostgreSQL 16 `40P01` deadlock (`200` / `500`) when deleting two active sessions (`100 kg` and `90 kg`) for the same `(user_id, exercise_id)` at the same time. Because `personal_records.source_session_id` has an `ON DELETE RESTRICT` foreign key to `workout_sessions`, updating it acquires a `FOR KEY SHARE` lock on the target remaining session (`S90`). Transaction A (`DELETE S100`) held `FOR UPDATE` on `S100` + PR rows and waited for `FOR KEY SHARE` on `S90`, while Transaction B (`DELETE S90`) held `FOR UPDATE` on `S90` and waited for the PR rows held by A—forming a circular wait.

**Fix applied**

Reordered and downgraded the soft-delete locks across `workout-logging.service.ts`, `personal-records.service.ts`, and `personal-records.repository.ts`:

1. Read session metadata (`id`, `user_id`, `deleted_at`) and sorted `exerciseIds` without locking (fail fast with `404` if missing or already deleted).
2. Lock `personal_records` rows in deterministic `(exercise_id ASC, metric_type ASC)` order **before** locking `workout_sessions`.
3. Lock `workout_sessions` with `FOR NO KEY UPDATE` (soft delete updates `deleted_at`, not primary key `id`, avoiding conflict with FK `FOR KEY SHARE`).
4. Re-check `(!lockedSession || lockedSession.deletedAt)` after acquiring the lock so concurrent double-`DELETE` on the same session still resolves to `[200, 404]`.
5. Added unit tests covering lock call order, post-lock `deleted_at` re-check, and `FOR NO KEY UPDATE` delegation (`23` unit suites / `105` tests), and re-verified the live PG16 concurrency suite (`8` E2E suites / `55` tests).

**Benefit / impact after fixing**

Concurrent deletes across different sessions for the same exercise now serialize cleanly on `personal_records` first, removing the `40P01` deadlock cycle observed under stress testing while keeping double-delete idempotency (`[200, 404]`) and relational `ON DELETE RESTRICT` integrity intact. Root-cause logs and `EXPLAIN (ANALYZE, BUFFERS)` findings are documented in `application_docs/03_DATABASE_DESIGN/PERFORMANCE_NOTES.md` (committed in `7291cfc`).

## 3. Prompting Strategy

An iterative, context-driven prompting strategy was used instead of asking AI to generate the entire application in one request:

1. **Shared rules & project memory:** Maintained repository-level rule files (`.cursor/rules/*.mdc`), architecture decisions (`ai_docs/DECISION_LOG.md`), API/database specs (`application_docs/`), and a live prompt tracker (`ai_docs/prompts/PROMPT_TRACKER.md`) so each prompt inherited consistent conventions (strict TypeScript, ESLint naming rules, security hardening, `snake_case` DB, modular monolith boundaries).
2. **Task decomposition (`P00`–`P12`):** Executed strictly one scoped prompt per step (`ai_docs/prompts/P0x_*.md`) with explicit **Reference Context**, **Allowed Files (Strict Scope)**, **Acceptance Criteria**, and **Security Checklist**.
3. **Design before code:** Challenged AI assumptions and finalized trade-offs (`ADR-01` through `ADR-17`) before prompting Cursor to implement each module.
4. **Mandatory verification gate:** Every implementation prompt ran `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:e2e` (against live Docker PostgreSQL 16), `npm run build`, and a static security pattern grep (`queryRawUnsafe|executeRawUnsafe|new RegExp\(|eval\(|Function\(`) before human review and commit.
5. **Targeted review & follow-up commits:** Issues caught during review (e.g., `P03` FK drift, `P05` uppercase UUID/error codes, local `P1012`) were fixed through narrow follow-up prompts or separate commits rather than broad rewrites.

## 4. Human Review and Responsibility

AI assistance does not replace engineering ownership.

The developer is responsible for:

- Validating business requirements and spec alignment (for example, noting the naming difference between `IDEMPOTENCY_KEY_PAYLOAD_MISMATCH` in code/tests and `IDEMPOTENCY_PAYLOAD_MISMATCH` in `API_SPECIFICATION.md` for final doc reconciliation in `P12`).
- Reviewing architectural decisions and rejecting unsafe or unnecessary shortcuts.
- Identifying incorrect or incomplete AI suggestions across module boundaries (not just single-file diffs).
- Understanding generated code, SQL constraints, migration parity, and transaction/locking semantics (`READ COMMITTED`, `ON CONFLICT DO NOTHING`, `ON DELETE RESTRICT`).
- Running real tests (including PostgreSQL 16 concurrency and rollback E2E tests) and testing local dev startup paths.
- Accepting, refining, or rejecting implementation changes before committing.

AI-generated code is not considered complete until it has passed code review, static checks, and relevant tests.

## 5. Development and Git History

Development is organized into incremental phases, verified via `git log`:

| Phase / Step | Commit | Summary |
|---|---|---|
| Setup (`P00`) | `54fbed9` | `.cursor/rules/*.mdc` and `ai_docs/prompts/` baseline |
| Phase 1 (`P01`) | `887f453` | NestJS 11 bootstrap, TS 5.9 strict, ESLint naming rules, fail-fast env validation |
| Phase 1 (`P02`) | `ff76a90` | Docker Compose (PG16), non-root Dockerfile (`uid=1000(node)`), PrismaService, Pino, ExceptionFilter, Helmet/CORS/ValidationPipe, `/health`, Swagger |
| Phase 2 (`P03`) | `cac16da` | Full Prisma schema (10 tables) + custom SQL migration (`pg_trgm`, 14 `RESTRICT` FKs, 23 `CHECK`s, 32 indexes) |
| Docs checkpoint | `3e9912e` | ADR log, AI workflow, handoff context, and prompt tracker through `P03` |
| Phase 2 (`P04`) | `c47e052` | Idempotent seed script (`11` muscle groups, `11` exercises, `25` mappings), `UnitConversionModule` (`decimal.js`, Strategy/Registry), `ExerciseCatalogModule`, UTC date utils (`6` unit suites / `24` tests) |
| Phase 3 (`P05`) | `d1541a1` | `WorkoutLoggingModule` with strict DTOs, catalog lookup, atomic bulk write (`8` unit suites / `35` tests, `2` E2E suites / `6` tests) |
| Docs checkpoint | `d6e362b` | AI verification log covering `P00`–`P05` |
| Phase 3 (`P06`) | `4fd2b02` | Atomic `Idempotency-Key` (SHA-256 + `timingSafeEqual` + `ON CONFLICT DO NOTHING`), custom error-code pass-through, `503`/`500+` logging, lowercase UUID lookup, rollback & 8-way concurrency E2E (`10` unit suites / `45` tests, `3` E2E suites / `13` tests) |
| Bugfix (`prisma`) | `c05d80c` | Pass validated `AppConfigService.databaseUrl` explicitly into `PrismaService` to fix local `P1012` startup error |
| Docs checkpoint | `f2ddee9` | Updated `AI_WORKFLOW.md` with `P05`–`P06` reviews and rejected suggestions |
| Phase 4 (`P07`) | `600f4ae` | `WorkoutHistoryModule` with escaped `ILIKE`, UTC half-open bounds, muscle group filter (code/UUID), `kg`/`lb` conversion, base64url cursor pagination (no `OFFSET`), batched child loading, and `prisma.service.ts` EOF newline (`15` unit suites / `56` tests, `4` E2E suites / `20` tests) |
| Phase 5 (`P08`) | `942b430` | `PersonalRecordsModule` pure `decimal.js` calculator (`WEIGHTED`/`BODYWEIGHT`, Epley FR-04), sorted lock order, parameterized `INSERT ... ON CONFLICT DO UPDATE WHERE`, history append & idempotency replay/rollback/concurrency E2E (`16` unit suites / `63` tests, `5` E2E suites / `26` tests) |
| Phase 5 (`P09`) | `adefd29` | PR snapshot/history/Period-Best compare endpoints, soft delete with transactional PR invalidation & rebuild, uppercase UUID fixes, rebuild query cache, `userId`-scoped history invalidation, and explicit `exerciseType` guards (`21` unit suites / `85` tests, `6` E2E suites / `36` tests) |
| Phase 6 (`P10` / `P10a`) | `bb18495` | Global `@nestjs/throttler` rate limiting (`429 RATE_LIMIT_EXCEEDED`, `/health` exempt), `413 PAYLOAD_TOO_LARGE`, non-blocking `AnomalyDetectionModule` inside POST tx, PG16 `MAX(weight_kg)` pushdown & DB `NOW()` window (`P10a`), security regression E2E (`23` unit suites / `100` tests, `7` E2E suites / `51` tests) |
| Docs checkpoint | `18b7fc3` | Updated `AI_WORKFLOW.md` with `P09`–`P10a` review findings and git hashes |
| Phase 6 (`P11`) | `7291cfc` | 50K+ dataset generator (`60,144` sets), live PG16 `EXPLAIN (ANALYZE, BUFFERS)` notes, `tsconfig.build.json` exclude fix, concurrency stress suite, and real `40P01` soft-delete deadlock lock-order fix (`23` unit suites / `105` tests, `8` E2E suites / `55` tests) |
| Phase 7 (`P12`) | Planned | Final root `README.md`, documentation reconciliation, clean Docker smoke verification, and final audit |

## 6. Key Takeaway

The main value of AI in this project is not simply generating code faster.

AI helps explore implementation options, draft modules, generate tests, and investigate edge cases. Engineering judgment is still required to catch cross-module integration bugs (like `P1012`), eliminate redundant database constraints (like `P03`), reject risky shortcuts (like `npm audit fix --force`), and verify actual PostgreSQL behavior under concurrency and rollback.

The final architecture and codebase reflect reviewed and deliberate engineering decisions rather than blindly accepting AI-generated output.