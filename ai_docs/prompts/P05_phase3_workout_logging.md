# P05: WorkoutLoggingModule — DTOs, Validation Bounds, Catalog Lookup & Atomic Bulk Write

- **Phase:** Phase 3 — Workout Logging
- **Depends On:** `P04` (`DONE`)
- **Status:** `READY`
- **Target Commit Message:** `feat(workout-logging): add workout session logging endpoint with atomic bulk writes`

## 1. Objective
Implement `WorkoutLoggingModule` with strict request DTO validation and bounds, controlled exercise catalog lookup (rejecting unknown/inactive `exerciseId`s), dual weight storage (`original_weight`, `original_unit`, normalized `weight_kg` via `UnitConversionService`), historical snapshots (`exercise_name_snapshot`, `exercise_type_snapshot`), and single-transaction atomic bulk creation of `workout_sessions`, `workout_exercises`, and `workout_sets`. Defer idempotency keys to `P06` and PR calculation/upsert to `P08`.

## 2. Reference Context (Read First)
- `@.cursor/rules/00-project-context.mdc`
- `@.cursor/rules/01-nestjs-coding-conventions.mdc`
- `@.cursor/rules/02-database-prisma-postgres.mdc`
- `@.cursor/rules/03-security-hardening.mdc`
- `@.cursor/rules/04-testing-and-quality.mdc`
- `@ai_docs/DECISION_LOG.md` (especially ADR-03, ADR-04, ADR-05, ADR-06, ADR-08, ADR-09, ADR-17)
- `@application_docs/04_API_DESIGN/API_SPECIFICATION.md`
- `@application_docs/03_DATABASE_DESIGN/DATA_DICTIONARY.md`
- `@prisma/schema.prisma`

## 3. Allowed Files (Strict Scope)
Create or modify ONLY:
- `src/modules/workout-logging/*` (module, controller, service, DTOs, mappers/types, unit specs)
- `src/modules/exercise-catalog/exercise-catalog.service.ts` and `exercise-catalog.service.spec.ts` (ONLY if fixing `findActiveByIds` silent `maxPageLimit` truncation / UUID check for bulk workout logging)
- `src/app.module.ts` (register `WorkoutLoggingModule`)
- `test/jest-e2e.json` (add `"testTimeout": 30000` so Windows cold-start hooks do not exceed 5s default)
- `test/workout-logging.e2e-spec.ts`
- `ai_docs/prompts/PROMPT_TRACKER.md` (update `P04` commit hash + `P05` status to `REVIEW` only)

**DO NOT MODIFY:** `prisma/schema.prisma`, `prisma/migrations/*`, `prisma/seed*.ts`, `src/modules/unit-conversion/*`, `src/config/*`, `src/common/filters/*`, `Dockerfile`, `docker-compose.yml`, `README.md`, or `application_docs/`.

## 4. Requirements & Acceptance Criteria
- [ ] **Endpoint & Contract Alignment:** Match the exact route, HTTP status (`201 Created`), request body fields, and response shape defined in `API_SPECIFICATION.md` (e.g., `POST /api/v1/workouts` or exact documented path). Keep Swagger decorators accurate.
- [ ] **Strict DTO Validation & Bounds (remember ADR-17 — PG `NUMERIC` accepts `'NaN'`):**
  - Validate `userId` (`@IsUUID()`), `workoutDate` (use `parseIso8601Utc` — reject invalid dates / missing timezone with `400`), `sourceType` (`MANUAL | AI_ASSISTED | IMPORTED`, default `MANUAL`).
  - Bound array sizes explicitly (`exercises` non-empty with reasonable max e.g. `<= 50`, `sets` per exercise non-empty with reasonable max e.g. `<= 100`, total sets check if specified in `API_SPECIFICATION.md`).
  - Validate `position` (positive integer, unique within session; allow repeating the same `exerciseId` across distinct positions per ADR-06).
  - Validate `setNumber` (positive integer, unique within each exercise occurrence), `reps` (`@IsInt()`, `>= 1`, realistic upper bound e.g. from `API_SPECIFICATION.md` or config).
  - Validate `weight` / `originalWeight` with `@IsNumber({ allowNaN: false, allowInfinity: false })` (or strict decimal string regex) `>= 0` and realistic upper bound; never accept `'NaN'`, `'Infinity'`, `'0xff'`, `'1e9999'`, or negative values.
  - Validate `unit` / `originalUnit` as non-empty bounded string normalized via `UnitConversionService.normalizeUnit` and validated against supported strategies (reject unknown units with `400`).
  - Apply `WEIGHTED` vs `BODYWEIGHT` weight semantics strictly as documented in `API_SPECIFICATION.md` (note any ambiguity clearly rather than inventing rules).
  - Remember `ValidationPipe` has `forbidNonWhitelisted: true` and `enableImplicitConversion: false`; ensure nested DTOs use `@ValidateNested({ each: true })` and `@Type(() => ...)`.
- [ ] **Controlled Catalog Lookup & Snapshots:**
  - Look up all unique `exerciseId`s via `ExerciseCatalogService.findActiveByIds` (ensure no silent truncation if unique count exceeds `maxPageLimit`).
  - If any `exerciseId` does not exist or has `is_active = false`, reject the ENTIRE request before writing with the exact status/error code in `API_SPECIFICATION.md` (e.g., `400`/`404`, no partial write).
  - Persist `exercise_name_snapshot` and `exercise_type_snapshot` from the catalog row at write time.
- [ ] **Atomic Bulk Write (`prisma.$transaction()`):**
  - Insert `workout_sessions`, `workout_exercises`, and `workout_sets` (including denormalized `workout_session_id` per ADR-09) inside a single transaction.
  - Store `original_weight`, normalized `original_unit`, and `weight_kg` (`Decimal` rounded `ROUND_HALF_UP` to 4 decimals via `UnitConversionService.toKg`).
  - Use deterministic ordering for `exercises` (`position`) and `sets` (`setNumber`) in both writes and response payload.
- [ ] **Tests (Unit + Real PG16 E2E):**
  - Unit tests covering DTO/service validation, `WEIGHTED` + `BODYWEIGHT` handling, duplicate `exerciseId` across different positions, duplicate `position` / `setNumber` rejection, unit conversion (`kg` + `lb`), inactive/unknown `exerciseId` rejection, and `NaN`/negative/huge-array bounds.
  - E2E tests (`test/workout-logging.e2e-spec.ts`) against local Docker PG16 verifying: `201` creation with both `kg` and `lb` sets persisted accurately (`original_weight`, `original_unit`, `weight_kg`), repeated `exerciseId` in one session, rollback atomicity (zero orphan `workout_sessions` / `workout_exercises` rows when a failure occurs), unknown `exerciseId` rejected, extra unknown JSON property rejected (`400`), and clean teardown of test rows in `afterAll` (in child-to-parent order respecting `ON DELETE RESTRICT`!).

## 5. Security Checklist
- [ ] Zero raw SQL string concatenation, `$queryRawUnsafe`, `$executeRawUnsafe`, or `new RegExp(userInput)`.
- [ ] Explicit `userId`, `exerciseId`, array lengths, weight (`allowNaN: false, allowInfinity: false`), and string length bounds.
- [ ] No internal DB stack traces or Prisma error details leaked in HTTP responses.
- [ ] Test cleanup deletes only records created by the test (`userId` scoped) without dropping tables or resetting seed data.

## 6. Verification Gate (Run & Paste Exact Output)
- `npm run lint`
- `npm run typecheck`
- `npm test`
- `npm run test:e2e`
- `npm run build`
- `grep -rnEi "queryRawUnsafe|executeRawUnsafe|new RegExp\(|eval\(|Function\(" src/ test/ || echo "(clean - no matches)"`
- `git status -u`