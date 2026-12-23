# P07: WorkoutHistoryModule — Filters, Unit Conversion, Cursor Pagination & Batch Loading

- **Phase:** Phase 4 — Workout History
- **Depends On:** `P06` (`DONE`)
- **Status:** `READY`
- **Target Commit Message:** `feat(workout-history): add filtered history query with unit conversion and cursor pagination` (body: `- Fix missing EOF newline in src/infrastructure/prisma/prisma.service.ts (prettier/prettier)`)

## 1. Objective
Implement `WorkoutHistoryModule` to retrieve a user's active (`deleted_at IS NULL`) workout sessions with case-insensitive partial exercise name matching (leveraging `pg_trgm` GIN indexes), UTC date range filtering (`[startOfUtcDay, nextUtcDayStart)` for date-only bounds or exact ISO-8601 UTC bounds), muscle group filtering, optional display unit conversion via `UnitConversionService` (preserving stored `original_weight` and `original_unit`), opaque keyset cursor pagination on `(workout_date DESC, id DESC)` (zero `OFFSET`), and N+1-free batch loading of exercises and sets.

## 2. Reference Context (Read First)
- `@.cursor/rules/00-project-context.mdc`
- `@.cursor/rules/01-nestjs-coding-conventions.mdc`
- `@.cursor/rules/02-database-prisma-postgres.mdc`
- `@.cursor/rules/03-security-hardening.mdc`
- `@.cursor/rules/04-testing-and-quality.mdc`
- `@ai_docs/DECISION_LOG.md` (especially ADR-05, ADR-08, ADR-09, ADR-12, ADR-14)
- `@application_docs/04_API_DESIGN/API_SPECIFICATION.md`
- `@application_docs/03_DATABASE_DESIGN/INDEX_STRATEGY.md`
- `@application_docs/03_DATABASE_DESIGN/DATA_DICTIONARY.md`
- `@prisma/schema.prisma`

## 3. Allowed Files (Strict Scope)
Create or modify ONLY:
- `src/modules/workout-history/*` (module, controller, service, DTOs, cursor util, error helpers, mapper/types, unit specs)
- `src/common/utils/utc-date.util.ts` and `src/common/utils/utc-date.util.spec.ts` (ONLY if needed for microsecond ISO fractions or `year >= 100` guard)
- `src/infrastructure/prisma/prisma.service.ts` (ONLY add the missing trailing EOF newline for `prettier/prettier`; do NOT modify logic)
- `src/app.module.ts` (register `WorkoutHistoryModule`)
- `test/workout-history.e2e-spec.ts`
- `ai_docs/prompts/PROMPT_TRACKER.md` (fill `P06` commit hash + set `P07` status to `REVIEW` only)

**DO NOT MODIFY:** `prisma/schema.prisma`, `prisma/migrations/*`, `prisma/seed*.ts`, `src/modules/unit-conversion/*`, `src/modules/exercise-catalog/*`, `src/modules/workout-logging/*`, `src/config/*`, `src/common/filters/*`, `Dockerfile`, `docker-compose.yml`, `README.md`, or `application_docs/`.

## 4. Requirements & Acceptance Criteria
- [ ] **Endpoint & Contract Alignment:** Match the exact route, HTTP status (`200 OK`), query parameters, and response envelope defined in `API_SPECIFICATION.md` (e.g., `GET /api/v1/workouts` or exact documented path) with accurate Swagger decorators.
- [ ] **Strict Query Validation & Bounds:**
  - `userId` (`@IsUUID('4')` or `@IsUUID()` matching contract — required).
  - Partial exercise search (`exercise` / `search` per spec): `@IsString()`, `@MaxLength(150)`, trimmed; reject empty-after-trim if appropriate or treat as omitted; NEVER use `new RegExp(userInput)` or raw SQL concatenation. If using SQL `ILIKE`, escape `\`, `%`, and `_` with `ESCAPE '\'`.
  - UTC date range (`from` / `to` or `startDate` / `endDate` per spec): accept strict ISO-8601 UTC timestamps via `parseIso8601Utc` (and `YYYY-MM-DD` date-only strings if documented in `API_SPECIFICATION.md`, expanding date-only bounds to half-open `[startOfUtcDay, nextUtcDayStart)` so `.999500` microsecond timestamps are never missed). Reject `from > to` and invalid calendar rollovers (e.g. `2026-02-31`) with `400`.
  - Muscle group filter: bounded string (code or UUID, case-insensitive) matching `exercise_muscle_groups` with active `muscle_groups` per `API_SPECIFICATION.md`.
  - Display unit conversion (`unit` / `displayUnit` per spec): optional; normalize via `UnitConversionService.normalizeUnit`, reject unsupported units with `400 UNSUPPORTED_UNIT`. Convert `weightKg` via `UnitConversionService.fromKg(weightKg, targetUnit, decimals)` for display while keeping stored `originalWeight` and `originalUnit` intact.
  - Pagination `limit`: integer parsed strictly (note `ValidationPipe` has `enableImplicitConversion: false`, so use `@Type(() => Number)` or explicit integer-string validation and reject decimals like `10.5`, `NaN`, `0`, negatives). Default to `AppConfigService.defaultPageLimit`, cap at `AppConfigService.maxPageLimit`.
- [ ] **Soft Delete & Partial Index Alignment:**
  - Always enforce `deleted_at IS NULL` (`deletedAt: null`) in the primary query so PostgreSQL can leverage `idx_ws_user_date_id_active` (`workout_sessions(user_id, workout_date DESC, id DESC) WHERE deleted_at IS NULL`).
- [ ] **Opaque Keyset Cursor Pagination (Zero `OFFSET`):**
  - Order deterministically by `workout_date DESC, id DESC`.
  - Cursor encodes `{ workoutDate, id }` in `base64url` JSON (no user secrets/internal DB info). Validate decoded cursor strictly: reject invalid base64, invalid JSON, non-object/extra keys, oversized cursor strings (`> 256` chars), invalid date, or invalid UUID with `400 INVALID_CURSOR`.
  - Filter strictly after cursor: `(workout_date < cursorDate) OR (workout_date = cursorDate AND id < cursorId)`. Fetch `limit + 1` rows to compute `hasMore` and `nextCursor`.
  - Guard against timestamp-precision mismatch (microseconds in PG vs milliseconds in JS `Date.toISOString()`) when serializing/parsing `workoutDate` in cursor if raw SQL returns microsecond strings; otherwise document millisecond consistency explicitly and test same-timestamp tie-breaking by `id DESC`.
- [ ] **Batch Loading (Zero N+1):**
  - Step 1: Query only the paginated `workout_sessions` rows (`limit + 1`) matching all active filters.
  - Step 2: If session IDs are non-empty, batch-load `workout_exercises` (`WHERE workout_session_id IN (...)`) and `workout_sets` (`WHERE workout_session_id IN (...)`, using the denormalized `workout_session_id` column per ADR-09) in bounded queries — NEVER loop `findMany` per session.
  - Assemble response deterministically in memory using `Map` (`exercises` sorted by `position ASC`, `sets` sorted by `set_number ASC`). Preserve `exercise_name_snapshot` and `exercise_type_snapshot` (ADR-05).
- [ ] **Tests (Unit + Real PG16 E2E):**
  - Unit tests: cursor encode/decode + malformed/tampered/oversized cursor rejection, date-range half-open `[startOfUtcDay, nextUtcDayStart)` and `from > to` validation, `LIKE` wildcard escaping (if using SQL `ILIKE`), unit conversion helper (`kg` / `lb`), batch assembly ordering & N+1 absence.
  - E2E tests (`test/workout-history.e2e-spec.ts`) on live Docker PG16:
    - Seed/insert multiple sessions spanning different UTC dates, identical `workout_date` tie-breakers, `WEIGHTED` + `BODYWEIGHT` exercises, `kg` + `lb` sets, and 1 soft-deleted session (`deleted_at = NOW()`).
    - Verify soft-deleted session is excluded.
    - Verify case-insensitive partial exercise match (e.g. `"bench"` matches `"Barbell Bench Press"`, `"100%"` / `"_"` literal does not act as wildcard).
    - Verify UTC date range boundary (session at `23:59:59.999Z` included in date-only `to`, next day `00:00:00.000Z` excluded; `+07:00` offset shifted properly).
    - Verify muscle group filter by code and UUID.
    - Verify display unit conversion (`unit=lb` converts `100 kg` while preserving `originalWeight` / `originalUnit`), and unknown `unit=oz` returns `400 UNSUPPORTED_UNIT`.
    - Verify cursor pagination traverses every active session across multiple pages with zero duplicates and zero gaps (including tie-breaking identical `workout_date` by `id DESC`), and tampered cursor returns `400 INVALID_CURSOR`.
    - Verify query uses `workoutSession` + batched child queries (not per-session loop) and cleans up all test rows in `afterAll` (child-to-parent order respecting `ON DELETE RESTRICT`).
- [ ] **Lint Carry-Over (EOF Newline):** Add the missing trailing newline at EOF in `src/infrastructure/prisma/prisma.service.ts` (zero logic changes) so `npm run lint` passes cleanly.

## 5. Security Checklist
- [ ] Zero `$queryRawUnsafe`, `$executeRawUnsafe`, raw SQL concatenation, or `new RegExp(userInput)`.
- [ ] Escape LIKE wildcards (`\`, `%`, `_`) if using parameterized `ILIKE` via `$queryRaw`.
- [ ] Strict cursor size/schema validation, `limit` cap (`maxPageLimit`), and `userId` UUID validation.
- [ ] Always include `deleted_at IS NULL` and `user_id` scoping on every read query.
- [ ] Zero internal DB errors or stack traces leaked in HTTP responses.

## 6. Verification Gate (Run & Paste Exact Output)
- `npm run lint`
- `npm run typecheck`
- `npm test`
- `npm run test:e2e`
- `npm run build`
- `grep -rnEi "queryRawUnsafe|executeRawUnsafe|new RegExp\(|eval\(|Function\(" src/ test/ || echo "(clean - no matches)"`
- `git status -u`
