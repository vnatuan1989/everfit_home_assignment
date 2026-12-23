# P10a: Patch P10 Review Findings — Pushdown Baseline MAX Query & DB-Clock Window for Anomaly Detection

- **Parent Prompt:** `P10` (`P10_phase6_rate_limit_anomaly_security.md`)
- **Type:** Post-Review Patch Prompt
- **Status:** `READY` (will be verified and committed with `P10`)
- **Trigger:** Human code review caught that `findBaselineMaxWeightKgByExerciseId` loaded all historical `workout_sets` rows into Node.js memory while holding write-transaction locks, and `countRecentActiveSessions` compared app clock (`Date.now()`) against PostgreSQL `created_at` (`NOW()`).

## Allowed Files (Strict Scope)
Modify or create ONLY:
- `src/modules/anomaly-detection/anomaly-detection.repository.ts`
- `src/modules/anomaly-detection/anomaly-detection.service.ts`
- `src/modules/anomaly-detection/anomaly-detection.repository.spec.ts` (new focused unit spec)
- `test/security.e2e-spec.ts` (ONLY if adding/adjusting regression assertions for baseline pushdown or DB-clock window)

**DO NOT MODIFY:** `prisma/*`, `application_docs/*`, `package.json`, `package-lock.json`, `src/app.module.ts`, `src/health/*`, `src/common/*`, `src/config/*`, `src/modules/workout-logging/*`, `src/modules/anomaly-detection/anomaly-detector.ts`, `src/modules/anomaly-detection/anomaly-detection.constants.ts`, or `ai_docs/prompts/PROMPT_TRACKER.md`.

## Required Fixes
1. **Push down `MAX(weight_kg)` aggregation to PostgreSQL — `anomaly-detection.repository.ts`:**
   - Replace `tx.workoutSet.findMany(...)` (which loads all historical sets into Node.js memory while holding write-transaction locks) in `findBaselineMaxWeightKgByExerciseId` with a single parameterized `tx.$queryRaw<BaselineMaxWeightRow[]>` using `Prisma.sql` and `Prisma.join`:
     ```sql
     SELECT
       we.exercise_id AS "exerciseId",
       MAX(ws.weight_kg) AS "maxWeightKg"
     FROM workout_sets ws
     JOIN workout_exercises we
       ON we.id = ws.workout_exercise_id
      AND we.workout_session_id = ws.workout_session_id
     JOIN workout_sessions s
       ON s.id = ws.workout_session_id
     WHERE s.user_id = ${normalizedUserId}::uuid
       AND s.deleted_at IS NULL
       AND s.id <> ${normalizedExcludeSessionId}::uuid
       AND we.exercise_id IN (${exerciseIdSql})
     GROUP BY we.exercise_id
     ```
   - Keep UUID normalization (`.toLowerCase()`) and deduplication on `exerciseIds`, short-circuit returning an empty `Map` when `normalizedExerciseIds.length === 0`, cast each ID with `Prisma.sql\`${exerciseId}::uuid\`` inside `Prisma.join(...)`, skip any row where `maxWeightKg` is `null`, and store `new Decimal(row.maxWeightKg.toString()).toFixed(4)` keyed by `row.exerciseId.toLowerCase()`.
   - Preserve the exact method signature and return type (`Promise>`).

2. **Use PostgreSQL DB clock for `HIGH_FREQUENCY_LOGGING` window — `anomaly-detection.repository.ts` & `anomaly-detection.service.ts`:**
   - Change `countRecentActiveSessions(tx, userId, since: Date)` to `countRecentActiveSessions(tx, userId, windowMs: number)` (validating `Number.isInteger(windowMs) && windowMs > 0`, throwing an `Error` otherwise).
   - Replace the app-clock `new Date(Date.now() - HIGH_FREQUENCY_WINDOW_MS)` call in `anomaly-detection.service.ts` by passing `HIGH_FREQUENCY_WINDOW_MS` directly.
   - Implement the count with parameterized `Prisma.sql`:
     ```sql
     SELECT COUNT(*)::int AS "count"
     FROM workout_sessions
     WHERE user_id = ${normalizedUserId}::uuid
       AND deleted_at IS NULL
       AND created_at >= NOW() - (${windowMs}::double precision * INTERVAL '1 millisecond')
     ```
   - Do **NOT** hardcode `INTERVAL '60 minutes'` (keep it driven by `HIGH_FREQUENCY_WINDOW_MS`).
   - Do **NOT** add advisory or table locks for the benign `READ COMMITTED` race between concurrent sessions #9/#10 (acceptable for non-blocking soft anomaly flags).

3. **Keep 1-flag-per-`anomalyType` behavior unchanged:**
   - Do **NOT** modify `anomaly-detector.ts`. Just keep the existing 1-flag-per-`anomalyType`-per-session design to avoid spamming `workout_anomalies`.

4. **Tests:**
   - Add `src/modules/anomaly-detection/anomaly-detection.repository.spec.ts` covering:
     - `findBaselineMaxWeightKgByExerciseId`: short-circuits on empty `exerciseIds` (no `$queryRaw` call), deduplicates/lowercases IDs, ignores `null` aggregates, and formats `Decimal` values to 4 decimal places keyed by lowercase `exerciseId`.
     - `countRecentActiveSessions`: returns numeric `count`, handles empty rows safely (`0`), and rejects non-positive/non-integer `windowMs`.
   - Ensure `test/security.e2e-spec.ts` passes cleanly against live PG16 (confirming the new `Prisma.sql` queries execute without PostgreSQL type/cast errors, ignore soft-deleted higher-weight baselines, and flag `WEIGHT_SPIKE` / `HIGH_FREQUENCY_LOGGING` as before). Add a small regression check only if uppercase `exerciseId` baseline lookup or soft-deleted baseline exclusion is not already covered.

5. **Read-Only Checks (Report Only — Do NOT Modify Migrations or Docs):**
   - Check `prisma/migrations/*/migration.sql` and report in your final summary:
     - The exact `CHECK` constraints on `workout_anomalies` (`anomaly_type`, `severity`, `status`) and whether they match `anomaly-detection.constants.ts`.
     - Whether `workout_sessions` currently has an index covering `(user_id, created_at)` (for `countRecentActiveSessions` benchmarking in `P11`).
     - Whether `application_docs/` specifies 1-flag-per-`anomalyType` or multi-exercise flags per session.

## Security & Quality Checklist
- [ ] Zero `$queryRawUnsafe`, `$executeRawUnsafe`, raw SQL concatenation, `new RegExp(userInput)`, `eval()`, or `Function()`.
- [ ] All raw queries use parameterized `Prisma.sql` / `Prisma.join` tagged templates exclusively and scope by `user_id` + `deleted_at IS NULL`.
- [ ] `Decimal` precision preserved (`toFixed(4)`); zero JS floating-point drift.

## Verification Gate (Run & Paste Exact Output)
- `npm run lint`
- `npm run typecheck`
- `npm test`
- `npm run test:e2e`
- `npm run build`
- `grep -rnEi "queryRawUnsafe|executeRawUnsafe|new RegExp\(|eval\(|Function\(" src/ test/ || echo "(clean - no matches)"`
- `git --no-pager status -u`
- `git --no-pager diff src/modules/anomaly-detection/`