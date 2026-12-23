# P09b: Fix Uppercase `sessionId` Bug in Soft-Delete PR Rebuild

- **Parent Prompt:** `P09` (`P09_phase5_pr_endpoints_soft_delete.md`)
- **Type:** Post-Review Patch Prompt
- **Status:** `DONE` (bundled into `P09` commit `adefd29`)
- **Trigger:** Human diff review caught that `DELETE /api/v1/workouts/:sessionId` with an uppercase UUID soft-deleted the session and invalidated history in PostgreSQL (case-insensitive) while strict JS `lockedRecord.sourceSessionId !== params.sessionId` skipped PR snapshot rebuild, causing silent data inconsistency.

## Allowed Files
- `src/modules/workout-logging/workout-logging.service.ts`
- `src/modules/personal-records/personal-records.service.ts`
- `src/modules/personal-records/personal-records.service.spec.ts`
- `test/personal-records.e2e-spec.ts`

## Fix
1. In `src/modules/workout-logging/workout-logging.service.ts` (`softDeleteWorkoutSession`), normalize `const normalizedSessionId = sessionId.toLowerCase();` (or use `lockedSession.id` after locking) and pass it to `findSessionExerciseIds`, `softDeleteSession`, `rebuildPrsAfterSessionDelete`, and the response `id`.
2. In `src/modules/personal-records/personal-records.service.ts` (`rebuildPrsAfterSessionDelete`), normalize `const normalizedSessionId = params.sessionId.toLowerCase();` and `const normalizedUserId = params.userId.toLowerCase();` so `lockedRecord.sourceSessionId !== normalizedSessionId` is case-safe even when invoked directly.
3. Add a regression test in `test/personal-records.e2e-spec.ts` sending `DELETE /api/v1/workouts/${sessionId.toUpperCase()}` on a current-PR session and asserting `recomputedPersonalRecords` is non-empty and `personal_records` is rebuilt cleanly.