# P09a: Fix P09 Review Findings — Uppercase UUID Normalization, Rebuild Query Caching & Defense-in-Depth

- **Parent Prompt:** `P09` (`P09_phase5_pr_endpoints_soft_delete.md`)
- **Type:** Post-Review Patch Prompt
- **Status:** `DONE` (bundled into `P09` commit `adefd29`)
- **Trigger:** Human code review caught uppercase UUID mismatch bugs in `PersonalRecordsQueryService`, redundant active-session queries during PR rebuild, missing `userId` scope in `invalidateHistoryForSession`, and silent `exerciseType` ternary fallbacks.

## Allowed Files (Strict Scope)
Modify ONLY:
- `src/modules/personal-records/personal-records-query.service.ts`
- `src/modules/personal-records/personal-records.service.ts`
- `src/modules/personal-records/personal-records.repository.ts`
- `src/modules/personal-records/personal-records.service.spec.ts`
- `test/personal-records.e2e-spec.ts`
- (Optional: add `src/modules/personal-records/personal-records-query.service.spec.ts` ONLY if unit tests are cleaner there)

**DO NOT MODIFY:** `prisma/*`, `application_docs/*`, `src/modules/workout-history/*`, `src/modules/workout-logging/*`, `src/modules/unit-conversion/*`, `src/modules/exercise-catalog/*`, `src/config/*`, `src/common/*`, or `ai_docs/prompts/PROMPT_TRACKER.md`.

## Required Fixes
1. **Fix uppercase UUID mismatch bug (Mandatory) — `personal-records-query.service.ts`:**
   - PostgreSQL compares UUIDs case-insensitively and always returns lowercase UUIDs, while `@IsUUID('4')` accepts uppercase input.
   - Normalize `const normalizedUserId = userId.toLowerCase();` in `findSnapshots`, `findHistory`, and `comparePeriods`, and use it for repository calls and response fields.
   - In `resolveSnapshotExerciseId`: return `query.exerciseId?.toLowerCase()` when `!query.exerciseCode`; when both `exerciseCode` and `exerciseId` are provided, compare `query.exerciseId.toLowerCase() !== catalogExercise.id.toLowerCase()` and return `catalogExercise.id.toLowerCase()`.
   - In `findHistory`: normalize `const normalizedExerciseId = query.exerciseId.toLowerCase();` for the repository call and response `exerciseId`.
   - In `comparePeriods`: normalize `const normalizedExerciseId = query.exerciseId.toLowerCase();` before querying, calling `calculateBestCandidateForMetric(...)` (which checks `candidate.exerciseId === exerciseId` strictly), and building the response `exerciseId`.
   - Also reject unknown `exerciseTypeSnapshot` explicitly (throw an `Error` instead of silently falling back to `'WEIGHTED'`) in `toExerciseType` in `personal-records-query.service.ts` and `toSessionEvaluationInput` in `personal-records.service.ts`.

2. **Avoid redundant active-session queries during PR rebuild — `personal-records.service.ts`:**
   - Inside `rebuildPrsAfterSessionDelete`, cache the result of `findActiveSessionsForExercise` in a `Map<string, SessionPrEvaluationInput[]>` keyed by `lockedRecord.exerciseId` within the function so rebuilding multiple metrics (`MAX_WEIGHT`, `MAX_SET_VOLUME`, `ESTIMATED_1RM`) for the same exercise queries PostgreSQL **once per `exerciseId`** instead of once per metric.

3. **Defense-in-depth `userId` scoping — `personal-records.repository.ts` & `personal-records.service.ts`:**
   - Add `userId` to `invalidateHistoryForSession(tx, userId, sessionId, invalidatedAt, invalidationReason)` and include `userId` in its `where` clause. Update callers and mocks accordingly.

4. **Tests:**
   - Add regression tests in `test/personal-records.e2e-spec.ts` (and/or unit spec) proving that **uppercase** `exerciseId` (e.g., `exerciseId.toUpperCase()`) returns matching results on:
     - `GET /api/v1/users/:userId/personal-records?exerciseId=<UPPER>&exerciseCode=<CODE>`
     - `GET /api/v1/users/:userId/personal-records/history?exerciseId=<UPPER>`
     - `GET /api/v1/users/:userId/personal-records/compare?exerciseId=<UPPER>&...` (must NOT return `null` periods)
   - Update/add unit test in `src/modules/personal-records/personal-records.service.spec.ts` verifying `findActiveSessionsForExercise` is called **only once** per `exerciseId` when rebuilding multiple `WEIGHTED` metrics, and `invalidateHistoryForSession` receives `userId`.

5. **Read-Only Spec Check (Report Only — Do NOT Silently Change Contracts):**
   - Read `application_docs/04_API_DESIGN/API_SPECIFICATION.md` for `GET /personal-records`, `/history`, and `/compare`, and report in your final summary:
     - Whether `/compare` expects `400` or `404` (and any error `code`) when `exerciseId` does not exist.
     - Whether `/history` expects `includeInvalidated` default `false` or `true`, and whether cursor/limit pagination is documented.
     - Whether `isAllTimePR` in `/compare` matches the documented tie-break semantics.

## Verification Gate (Run & Paste Exact Output)
- `npm run lint`
- `npm run typecheck`
- `npm test`
- `npm run test:e2e`
- `npm run build`
- `grep -rnEi "queryRawUnsafe|executeRawUnsafe|new RegExp\(|eval\(|Function\(" src/ test/ || echo "(clean - no matches)"`
- `git status -u`
- `git diff --stat`