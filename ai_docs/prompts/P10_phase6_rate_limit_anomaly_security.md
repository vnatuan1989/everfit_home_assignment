# P10: Rate Limiting (`@nestjs/throttler`), `AnomalyDetectionModule` (Non-Blocking Flags) & Security Regression Suite

- **Phase:** Phase 6 — Hardening, Anomalies & Verification
- **Depends On:** `P09` (`DONE` — `adefd29`)
- **Status:** `READY`
- **Target Commit Message:** `feat(security): add rate limiting, non-blocking anomaly detection, and security regression suite`

## 1. Objective
1. Enable configurable API rate limiting via `@nestjs/throttler` using the validated `AppConfigService` settings (`RATE_LIMIT_TTL_MS`, `RATE_LIMIT_MAX`), returning `429` with application code `RATE_LIMIT_EXCEEDED` while exempting health probes (`/health`, `/api/v1/health`).
2. Implement `AnomalyDetectionModule` to detect and persist **non-blocking** suspicious workout flags into `workout_anomalies` inside the existing `POST /api/v1/workouts` write `$transaction()`, returning `anomaliesFlagged` in the `201` response and inside stored `idempotency_keys` payloads without rejecting valid workouts.
3. Add a comprehensive live PG16 security regression suite (`test/security.e2e-spec.ts`) covering injection resistance, input/payload hardening, cross-user isolation, error sanitization, `Idempotency-Key` defenses, and `429` rate limiting.

## 2. Reference Context (Read First)
- `@.cursor/rules/00-project-context.mdc`
- `@.cursor/rules/01-nestjs-coding-conventions.mdc`
- `@.cursor/rules/02-database-prisma-postgres.mdc`
- `@.cursor/rules/03-security-hardening.mdc`
- `@.cursor/rules/04-testing-and-quality.mdc`
- `@ai_docs/DECISION_LOG.md` (all ADRs governing anomaly detection, non-blocking flags, rate limiting, and security hardening)
- `@application_docs/` (read exact anomaly types, severity values, thresholds, `anomaliesFlagged` response schema, and `429 RATE_LIMIT_EXCEEDED` contract — do NOT guess column names, anomaly codes, or thresholds)
- `@prisma/schema.prisma`
- `@prisma/migrations/` (verify exact columns, `CHECK` constraints, and `ON DELETE RESTRICT` FKs on `workout_anomalies`)
- `@src/config/app-config.service.ts`
- `@src/common/filters/global-exception.filter.ts`
- `@src/health/` (check exact health controller file name and routes)
- `@src/modules/workout-logging/workout-logging.service.ts`

## 3. Allowed Files (Strict Scope)
Create or modify ONLY:
- `package.json`, `package-lock.json` (ONLY to install `@nestjs/throttler` compatible with NestJS 11 if not already installed; do NOT run `npm audit fix --force`)
- `src/app.module.ts` (configure `ThrottlerModule.forRootAsync`, global `APP_GUARD` `ThrottlerGuard`, and import `AnomalyDetectionModule`)
- `src/health/*` (ONLY to apply `@SkipThrottle()` to health check probe endpoint(s))
- `src/common/filters/global-exception.filter.ts` and its unit spec (ensure `ThrottlerException` / HTTP `429` returns `code: 'RATE_LIMIT_EXCEEDED'` without leaking internals)
- `src/modules/anomaly-detection/*` (module, pure `decimal.js` detector/evaluator, repository/service, constants, types, unit specs)
- `src/modules/workout-logging/*` (import `AnomalyDetectionModule`, invoke anomaly evaluation + persistence inside `$transaction()` before `idempotencyKey.update`, populate `anomaliesFlagged` in mapper/types/response DTO, fix `toExerciseTypeSnapshot` silent fallback if touched, and update unit specs)
- `test/security.e2e-spec.ts` (live PG16 security & anomaly regression tests)
- `test/workout-logging.e2e-spec.ts`, `test/idempotency.e2e-spec.ts`, `test/pr-engine.e2e-spec.ts`, `test/personal-records.e2e-spec.ts` (ONLY if `afterAll`/`beforeAll` cleanup needs `workoutAnomaly.deleteMany` before `workoutSession.deleteMany` due to `ON DELETE RESTRICT`, or if an assertion checks `anomaliesFlagged: []` on a payload that legitimately triggers a flag)
- `ai_docs/prompts/PROMPT_TRACKER.md` (set `P10` status to `REVIEW` only; do NOT mark `DONE` and do NOT alter prior hashes)

**DO NOT MODIFY:** `prisma/schema.prisma`, `prisma/migrations/*`, `prisma/seed*.ts`, `src/modules/unit-conversion/*`, `src/modules/exercise-catalog/*`, `src/modules/workout-history/*`, `src/modules/personal-records/*`, `src/config/*`, `Dockerfile`, `docker-compose.yml`, `README.md`, or `application_docs/`.
**Scope Boundary:** Do NOT implement the 50K+ dataset generator, `EXPLAIN (ANALYZE, BUFFERS)` benchmarks, or `PERFORMANCE_NOTES.md` (`P11`), and do NOT perform the final `P12` README/audit pass.

## 4. Requirements & Acceptance Criteria
- [ ] **Spec-Exact Contracts (Zero Guessing):**
  - Read `prisma/schema.prisma`, `prisma/migrations/`, `DECISION_LOG.md`, and `application_docs/` first, and align every column name, anomaly type/code, severity, threshold, `anomaliesFlagged` response shape, and `429` contract strictly to the documented schema and spec.
  - Summarize in the final report the exact anomaly rules/thresholds applied, the `workout_anomalies` constraints matched, and the exact `@nestjs/throttler` version installed.
- [ ] **Rate Limiting (`@nestjs/throttler`):**
  - Check `package.json` first; install a NestJS 11-compatible `@nestjs/throttler` version (no `--force` upgrades) only if missing.
  - Configure `ThrottlerModule.forRootAsync` reading `ttl` and `limit` directly from the injected `@Global()` `AppConfigService` (verify exact getter names in `src/config/app-config.service.ts`).
  - Register `ThrottlerGuard` globally via `APP_GUARD` in `AppModule`.
  - Apply `@SkipThrottle()` to `/health` and `/api/v1/health` probe routes so container/orchestrator healthchecks are never blocked.
  - Update `GlobalExceptionFilter` so HTTP `429` / `ThrottlerException` consistently returns `statusCode: 429`, `code: 'RATE_LIMIT_EXCEEDED'`, and a clean client-safe message matching `API_SPECIFICATION.md`.
- [ ] **`AnomalyDetectionModule` (Pure Evaluator + Non-Blocking Persistence):**
  - Separate pure detection logic from Prisma/NestJS I/O for straightforward unit testing.
  - Use `decimal.js` (never raw JS floating-point arithmetic) for all weight/ratio/percentage/threshold comparisons.
  - Normalize UUIDs (`userId`, `exerciseId`, `sessionId`) with `.toLowerCase()` before building or looking up `Map`/`Set` entries (avoiding the uppercase UUID mismatch class caught in `P05` and `P09`).
  - Evaluate anomalies against documented rules (e.g., extreme load/reps, sudden weight spike vs. historical active baseline `deleted_at IS NULL`, etc. — strictly matching `DECISION_LOG.md` / `application_docs/`).
  - Run evaluation and `workout_anomalies` persistence **inside the same `prismaService.$transaction()`** as `workout_sessions`, `workout_exercises`, `workout_sets`, `personal_records`, and `idempotency_keys` (`tx: Prisma.TransactionClient`).
  - Anomalies are strictly **non-blocking**: the workout still succeeds with HTTP `201`, populates `anomaliesFlagged` with the exact documented shape (empty `[]` when none detected), and persists matching rows in `workout_anomalies`.
  - Compute `anomaliesFlagged` **before** `idempotencyKey.update` writes `responseBody`, so replaying an `Idempotency-Key` returns the exact original `anomaliesFlagged` (`X-Idempotency-Replay: true`) without duplicating `workout_anomalies` rows.
  - Any unexpected DB error while persisting `workout_anomalies` must roll back the entire write transaction cleanly (zero orphan rows).
  - Replace the silent ternary fallback in `toExerciseTypeSnapshot` inside `src/modules/workout-logging/workout-logging.service.ts` with an explicit guard throwing an `Error` on unsupported values (closing the deferred `P08` item while touching the file).
- [ ] **Tests (Unit + Live PG16 Security Regression Suite):**
  - **Unit tests (`src/modules/anomaly-detection/*.spec.ts`, `global-exception.filter.spec.ts`, `workout-logging.service.spec.ts`):**
    - Normal workouts produce `anomaliesFlagged: []`.
    - Each documented anomaly rule triggers at/beyond its exact threshold and does NOT trigger just below it (`decimal.js` boundary cases and `lb`-converted weights).
    - Uppercase `exerciseId` / `userId` matches baseline lookups accurately.
    - `GlobalExceptionFilter` maps `429` / `ThrottlerException` to `code: 'RATE_LIMIT_EXCEEDED'` without leaking internals.
    - `workout-logging.service.spec.ts` asserts `evaluateAndPersistSessionPrs` and anomaly evaluation receive `tx` and expected inputs.
  - **E2E Security & Anomaly Regression Suite (`test/security.e2e-spec.ts`) on live Docker PG16:**
    - **Anomaly flagging (non-blocking):** triggering payload returns `201` with populated `anomaliesFlagged` and persists rows in `workout_anomalies`; normal payload returns `anomaliesFlagged: []` and zero rows; idempotency replay returns identical `anomaliesFlagged` with zero duplicate `workout_anomalies` rows; forced failure during anomaly persistence rolls back the entire session, PR rows, anomalies, and idempotency key (`mockRestore()` inside `try/finally`).
    - **Rate limiting:** bootstrap a dedicated test Nest app with a low `RATE_LIMIT_MAX` (e.g., `3` requests per `60000` ms) and verify requests within limit return `200`, the `(limit + 1)`th request returns `429` with `code: 'RATE_LIMIT_EXCEEDED'`, and `/health` remains exempt (`200`).
    - **Injection & input hardening:** SQL injection payloads in `exerciseName`, `muscleGroup`, `userId`, `exerciseId`, `exerciseCode`, `cursor`, `unit`; `ILIKE` wildcard literals (`%`, `_`, `\`); oversized strings (`> 150` / `> 50` / `> 256` chars); malformed/oversized `Idempotency-Key` headers (spaces, CRLF/control chars, length `> 128`); unknown DTO properties & `__proto__`/`constructor` keys rejected safely; oversized JSON body (`> 1mb`) returns `413`; invalid `workout-history` bounds (`fromDate > toDate`, `2026-02-31`, `limit=0`/`10.5`/`101`, `lb`-origin round-trip & multi-set order).
    - **Error sanitization & headers:** Helmet security headers present; `404` / `400` / `422` / `429` / `500` responses expose clean error envelopes with zero stack traces or `PrismaClient` internals.
    - **Cross-user isolation:** User A cannot read User B's sessions, PR snapshots, PR history, or Period-Best comparisons.
    - **Carry-over E2E checks:** verify `422 INVALID_EXERCISE_WEIGHT` (e.g., `WEIGHTED` with `0` weight and `BODYWEIGHT` with `> 0` weight) and `409 IDEMPOTENCY_KEY_PAYLOAD_MISMATCH` if not already covered.
    - Clean up all test rows in `beforeAll` and `afterAll` in child-to-parent order respecting `ON DELETE RESTRICT` (`workout_anomalies`, `personal_record_history`, `personal_records`, `idempotency_keys` before `workout_sets`, `workout_exercises`, `workout_sessions`).

## 5. Security Checklist
- [ ] Zero `$queryRawUnsafe`, `$executeRawUnsafe`, raw SQL concatenation, `new RegExp(userInput)`, `eval()`, or `Function()`.
- [ ] All anomaly queries and inserts use typed Prisma filters or parameterized `Prisma.sql`, scoped by `user_id` (and `deleted_at IS NULL` when reading baseline sessions).
- [ ] `@nestjs/throttler` runs globally with `AppConfigService` settings; no hard-coded secret/limit overrides bypassing env validation; `/health` probes exempt via `@SkipThrottle()`.
- [ ] All `429` / `4xx` / `5xx` responses expose safe machine-readable `code` values with zero stack traces or DB internals leaked.
- [ ] Run `npm audit --omit=dev` and report any new runtime advisories (do NOT run `npm audit fix --force`).

## 6. Verification Gate (Run & Paste Exact Output)
- `npm run lint`
- `npm run typecheck`
- `npm test`
- `npm run test:e2e`
- `npm run build`
- `npm audit --omit=dev`
- `grep -rnEi "queryRawUnsafe|executeRawUnsafe|new RegExp\(|eval\(|Function\(" src/ test/ || echo "(clean - no matches)"`
- `git --no-pager status -u`