# P06: Idempotency Keys, Custom Error Codes & Concurrency/Rollback Verification

- **Phase:** Phase 3 — Workout Logging (Reliability & Idempotency)
- **Depends On:** `P05` (`DONE`)
- **Status:** `READY`
- **Target Commit Message:** `feat(workout-logging): add atomic idempotency keys, custom error codes, and concurrency tests`

## 1. Objective
Add race-safe, single-transaction idempotency handling (`Idempotency-Key` header + canonical SHA-256 request hash) to `POST /api/v1/workouts` backed by the `idempotency_keys` table (zero dangling `PROCESSING` rows on failure per ADR-13 & ADR-17). Also roll in the two `P05` review carry-overs: custom error-code pass-through in `GlobalExceptionFilter` (plus `503` code & `>= 500` server-side logging) and case-insensitive `exerciseId` lookup in `WorkoutLoggingService`.

## 2. Reference Context (Read First)
- `@.cursor/rules/00-project-context.mdc`
- `@.cursor/rules/01-nestjs-coding-conventions.mdc`
- `@.cursor/rules/02-database-prisma-postgres.mdc`
- `@.cursor/rules/03-security-hardening.mdc`
- `@.cursor/rules/04-testing-and-quality.mdc`
- `@ai_docs/DECISION_LOG.md` (especially ADR-13, ADR-15, ADR-17)
- `@application_docs/04_API_DESIGN/API_SPECIFICATION.md`
- `@application_docs/03_DATABASE_DESIGN/DATA_DICTIONARY.md`
- `@prisma/schema.prisma`

## 3. Allowed Files (Strict Scope)
Create or modify ONLY:
- `src/common/filters/global-exception.filter.ts` and `src/common/filters/global-exception.filter.spec.ts`
- `src/modules/workout-logging/*` (add idempotency helper/canonical hash utility, integrate `Idempotency-Key` header in controller & service, emit spec error codes, fix `exerciseId.toLowerCase()` lookup, replace `toKg(0, ...)` membership check with `getSupportedUnits()`, update specs)
- `test/workout-logging.e2e-spec.ts` (wrap `transactionSpy.mockRestore()` in `try/finally`, add uppercase UUID assertion if appropriate)
- `test/idempotency.e2e-spec.ts` (new E2E + real PG16 concurrency tests)
- `ai_docs/prompts/PROMPT_TRACKER.md` (fill `P05` commit hash + set `P06` status to `REVIEW` only)

**DO NOT MODIFY:** `prisma/schema.prisma`, `prisma/migrations/*`, `prisma/seed*.ts`, `src/modules/unit-conversion/*`, `src/modules/exercise-catalog/*`, `src/config/*`, `Dockerfile`, `docker-compose.yml`, `README.md`, or `application_docs/`.

## 4. Requirements & Acceptance Criteria
- [ ] **`GlobalExceptionFilter` Custom Error Codes & 5xx Logging (`P05` carry-over):**
  - For `4xx` `HttpException` responses containing an object with string `code` matching `/^[A-Z0-9_]{1,64}$/`, emit that exact `code` (and keep `errorCode` synced for backward compatibility until a dedicated cleanup).
  - Map HTTP `503` to `SERVICE_UNAVAILABLE` instead of `INTERNAL_SERVER_ERROR`.
  - Log `statusCode >= 500` errors server-side via Nest `Logger.error` including `requestId` and `path` (never return stack traces or raw DB errors in the HTTP response body).
  - Emit spec-aligned codes from `WorkoutLoggingService`: `EXERCISE_NOT_FOUND_OR_INACTIVE` (`422`), `UNSUPPORTED_UNIT` (`400`), `INVALID_EXERCISE_WEIGHT` (`422`), `IDEMPOTENCY_KEY_INVALID` (`400`), `IDEMPOTENCY_KEY_PAYLOAD_MISMATCH` (`409`), `IDEMPOTENCY_KEY_IN_PROGRESS` (`409`).
- [ ] **`P05` Minor Fixes in `WorkoutLoggingService`:**
  - Normalize `exerciseId` to lowercase when building `catalogById` keys and looking up entries so uppercase v4 UUIDs never produce false `422`s.
  - Replace `this.unitConversionService.toKg(0, normalizedUnit)` check with `!this.unitConversionService.getSupportedUnits().includes(normalizedUnit)`.
- [ ] **`Idempotency-Key` Header Handling:**
  - Follow `API_SPECIFICATION.md` on whether `Idempotency-Key` is optional or required (if optional, requests without the header behave identically to `P05`; if provided, trim and reject empty/overlong `> 128` chars or unsafe chars outside `/^[A-Za-z0-9._:-]+$/` with `400 IDEMPOTENCY_KEY_INVALID`).
- [ ] **Canonical SHA-256 Request Hash:**
  - Build a deterministic canonical JSON serializer (recursively sorting object keys, preserving array order, normalizing `userId` case, normalized `workoutDate` ISO UTC, `sourceType` default, normalized `unit`, exact numeric/decimal weight representation) and hash with Node `crypto.createHash('sha256')`.
  - Use `crypto.timingSafeEqual` when comparing fixed-length hex/buffer digests (or buffer digests).
  - Same semantic payload with different JSON key order or equivalent timezone offset (e.g. `+07:00` vs `Z`) must produce the same hash; changing `reps`, `weight`, `unit`, `exerciseId`, or `workoutDate` must produce a different hash (`409`).
- [ ] **Race-Safe Single-Transaction PostgreSQL Flow (ADR-13 & ADR-17):**
  - Inside `prismaService.$transaction()`:
    1. Run parameterized `INSERT INTO idempotency_keys (id, user_id, idempotency_key, request_hash, status, resource_id, response_status, response_body, created_at, expires_at) VALUES (gen_random_uuid(), ${userId}::uuid, ${idempotencyKey}, ${requestHash}, 'PROCESSING', NULL, NULL, NULL, NOW(), NOW() + INTERVAL '24 hours') ON CONFLICT (user_id, idempotency_key) DO NOTHING RETURNING id`.
    2. **If row inserted (won race):** create `workout_sessions`, `workout_exercises`, and `workout_sets`, build the response DTO, then `UPDATE idempotency_keys SET status = 'COMPLETED', resource_id = session.id, response_status = 201, response_body = ... WHERE id = insertedId` — ALL in the **same transaction**. Any thrown error rolls back both the session and the `PROCESSING` row automatically (zero dangling `PROCESSING` keys; never persist `'FAILED'`).
    3. **If 0 rows returned (conflict):** under PostgreSQL `READ COMMITTED`, `ON CONFLICT DO NOTHING` waits for an uncommitted winning insert to finish before returning. Immediately query `idempotency_keys` by `(user_id, idempotency_key)`:
       - Compare `request_hash` with `timingSafeEqual`: mismatch → throw `409 Conflict` (`IDEMPOTENCY_KEY_PAYLOAD_MISMATCH`).
       - If `status === 'PROCESSING'` → throw `409 Conflict` (`IDEMPOTENCY_KEY_IN_PROGRESS`).
       - If `status === 'COMPLETED'` → return stored `response_status` and `response_body` (add header `X-Idempotency-Replay: true` if compatible with `API_SPECIFICATION.md`). Note expiry handling clearly if `expires_at <= NOW()`.
  - Handle the edge case where `resource_id` points to a session later soft-deleted (still replays the original `201` creation response).
  - Verify `workout-logging.controller.ts` sets the actual HTTP status code (`201` on creation and replay per stored `response_status`, or document exact replay status per `API_SPECIFICATION.md`).
- [ ] **Tests (Unit + Real PG16 E2E & Concurrency):**
  - Unit tests: canonical SHA-256 hash stability across key order/timezone offset, mismatch on changed weight/reps/unit, invalid `Idempotency-Key` header, `GlobalExceptionFilter` custom `code` validation (accept valid uppercase code, reject malformed/injection strings), `503` → `SERVICE_UNAVAILABLE`, `>= 500` logs via `Logger.error` without leaking to body.
  - E2E tests (`test/idempotency.e2e-spec.ts`) on live Docker PG16:
    - Replay same `Idempotency-Key` + payload returns identical `id` and creates only **1** `workout_sessions` row.
    - Same `Idempotency-Key` with different payload returns `409` (`IDEMPOTENCY_KEY_PAYLOAD_MISMATCH`).
    - Same `Idempotency-Key` scoped to a **different `userId`** succeeds independently (composite unique `(user_id, idempotency_key)`).
    - **Concurrency test:** `Promise.all` with **8 simultaneous** identical requests sharing one `Idempotency-Key` → all succeed with the exact same `session.id`, DB holds exactly **1** `workout_sessions` row and **1** `idempotency_keys` row (`status = 'COMPLETED'`).
    - **Rollback & retry test:** force an error after `INSERT idempotency_keys` inside `$transaction` → returns `500`, zero rows in `idempotency_keys` and `workout_sessions`, subsequent retry with the same `Idempotency-Key` succeeds (`201`).
    - **Custom error codes verified:** unknown `exerciseId` → `422` (`EXERCISE_NOT_FOUND_OR_INACTIVE`), unsupported unit → `400` (`UNSUPPORTED_UNIT`), uppercase UUID `exerciseId` → `201`.
    - **`afterAll` cleanup order (respect `ON DELETE RESTRICT`!):** delete `idempotency_keys` FIRST, then `workout_sets`, `workout_exercises`, `workout_sessions`, scoped strictly to test `userId`s.

## 5. Security Checklist
- [ ] Zero `$queryRawUnsafe`, `$executeRawUnsafe`, string-concatenated SQL, or `new RegExp(userInput)`.
- [ ] Strict `Idempotency-Key` header bounds (`1..128` chars, safe ASCII charset) — never logged raw if treated as sensitive or unbounded.
- [ ] `timingSafeEqual` for SHA-256 digest comparison (check equal byte lengths first).
- [ ] Parameterized tagged-template `$queryRaw` only for `INSERT ... ON CONFLICT DO NOTHING`.
- [ ] `GlobalExceptionFilter` never reflects arbitrary/malformed `code` strings or internal stack traces/SQL errors.

## 6. Verification Gate (Run & Paste Exact Output)
- `npm run lint`
- `npm run typecheck`
- `npm test`
- `npm run test:e2e`
- `npm run build`
- `grep -rnEi "queryRawUnsafe|executeRawUnsafe|new RegExp\(|eval\(|Function\(" src/ test/ || echo "(clean - no matches)"`
- `git status -u`