# Everfit Workout Logging API — AI Architect Handoff Context

**Purpose:** Attach or paste this file at the start of a new chat session so the AI Architect & Reviewer (Gemini) has full context without losing approved decisions.  
**Last Updated:** 2026-12-22  
**Current Milestone:** `P00`–`P03` Done (Phase 1 & Phase 2 DB schema verified on Docker PG16) → Ready for **`P04`: Idempotent Seed, `UnitConversionModule`, `ExerciseCatalogModule` & UTC Date Utils**

---

## 1. Role & Working Agreement

You are acting as the **Senior Software Architect & Code Reviewer** for the **Everfit Workout Logging API** assignment.

Follow the 8-step workflow per phase from `APPLICATION_ROADMAP.md` (tracked per prompt `P00`–`P12` in `ai_docs/prompts/PROMPT_TRACKER.md`):
1. Analyze
2. Review and discuss
3. Approve design
4. Prepare focused Cursor implementation prompt
5. *(Developer runs Cursor to implement)*
6. Review generated code (`git diff`, key files, migrations, tests)
7. Verify tests & edge cases
8. Accept phase and update documentation (`PROMPT_TRACKER.md`, `AI_WORKFLOW.md`, `DECISION_LOG.md`, `AI_VERIFY.md`)

**Rules:**
- Do **not** alter approved Phase 0 decisions unless explicitly challenged and agreed upon.
- Prioritize data integrity, concurrency safety, PostgreSQL performance (≥ 50,000 entries/user), and extensibility.
- Execute strictly 1 prompt at a time; do not start the next prompt until verification, security review, and git commit pass.
- Keep documentation concise and ready to be used directly by Cursor or included in the final Everfit submission.

---

## 2. Core Approved Decisions & Pinned Stack

- **Stack (pinned in repo):** Node.js (`>=20.19.0`, Docker `node:22-alpine`) + NestJS `^11.2.14` (Express 5 via `@nestjs/platform-express`) + TypeScript `^5.9.3` (`strict`, `noUncheckedIndexedAccess`) + PostgreSQL `16-alpine` + Prisma `^6.19.3` + `class-validator` `^0.15.1` + Swagger `^11.4.8` + `nestjs-pino` `^4.6.1` + Helmet `^8.3.1` + Jest `^30.5.2` / Supertest `^7.3.2` + Docker Compose.
- **Architecture:** Modular Monolith (`ExerciseCatalog`, `WorkoutLogging`, `WorkoutHistory`, `PersonalRecords`, `UnitConversion`, `AnomalyDetection`).
- **No `users` table:** Auth is out of scope; `user_id` is an external `UUID`.
- **Controlled Exercise Catalog:** Clients cannot submit arbitrary custom exercise names; `exercise_id` is required, `exercise_type` (`WEIGHTED` / `BODYWEIGHT`) is immutable once used, and `exercise_name_snapshot` + `exercise_type_snapshot` preserve history.
- **Dual Weight Storage & Extensible Units:** Store `original_weight NUMERIC(12,4)`, `original_unit VARCHAR(20)` (no DB enum, `CHECK (LENGTH(TRIM(original_unit)) > 0)`), and normalized `weight_kg NUMERIC(12,4)`. Use `UnitConversionRegistry` (Strategy Pattern backed by `Map` + `decimal.js`) so adding `stone` requires zero DB migrations.
- **PR Architecture:** Dedicated `personal_records` (current snapshot, O(1) read) + `personal_record_history` (append-only milestones), values stored as `NUMERIC(14,4)`.
  - Weighted: `MAX_WEIGHT`, `MAX_SET_VOLUME`, `ESTIMATED_1RM` (Epley).
  - Bodyweight: `MAX_REPS`, `MAX_SESSION_REPS` (`source_set_id IS NULL`).
  - Time-range comparison uses **Period-Best** semantics (`current` vs. `previous` + `delta` / `deltaPercent` / `isAllTimePR`).
- **Soft Delete & Referential Integrity:** Soft-delete `workout_sessions` (`deleted_at`, `deleted_by`, `deletion_reason`); all FKs use `ON DELETE RESTRICT ON UPDATE RESTRICT`; composite FKs enforce same-session ownership (`fk_set_exercise_session`, `fk_pr_source_set_session`, `fk_prh_source_set_session`); soft-delete transactionally invalidates PR history and rebuilds affected PR snapshots.
- **Concurrency & Idempotency:** Dedicated `idempotency_keys` table (`status IN ('PROCESSING', 'COMPLETED')`) committed in the same transaction; sorted lock order + atomic conditional `UPSERT` for PRs.
- **Indexing:** `pg_trgm 1.6` GIN indexes on `exercises(name)` and `workout_exercises(exercise_name_snapshot)`, partial unique `uq_exercise_primary_muscle`, partial B-Tree `idx_ws_user_date_id_active` (`WHERE deleted_at IS NULL`) and `idx_prh_user_ex_metric_date` (`WHERE invalidated_at IS NULL`).
- **Time Estimation:** 28–30 hours total (7–9 calendar days at 3–4 hours/day).

---

## 3. Current Implementation Status & Operational Notes

### Completed & Verified Commits
| Prompt | Commit | Status | Summary |
|---|---|---|---|
| `P00` | `54fbed9` | `DONE` | `.cursor/rules/*.mdc` (6 files), `ai_docs/prompts/` tracker baseline |
| `P01` | `887f453` | `DONE` | NestJS 11 + TS 5.9 bootstrap, strict TS, ESLint naming rules (`PascalCase`/`camelCase`), fail-fast env validation, `@Global()` `AppConfigModule` |
| `P02` | `ff76a90` | `DONE` (runtime verified) | Multi-stage `Dockerfile` (`uid=1000(node)`), `.dockerignore`, `docker-compose.yml` (PG16 bound `127.0.0.1`), `PrismaService`, Pino logging with redaction & `X-Request-Id` regex sanitization, `GlobalExceptionFilter`, Helmet v8, CORS (`credentials: false`), `ValidationPipe`, `/health` & `/api/v1/health` (200), Swagger (`/api/docs` returns 404 in prod), `health.e2e-spec.ts` passed (`--testTimeout=30000`) |
| `P03` | `cac16da` | `DONE` (runtime verified) | 10-table Prisma schema + custom migration `20261222142300_init_schema`; applied via `prisma migrate deploy` on PG16; verified `pg_trgm 1.6`, 10 domain tables (no `users`), 14 `RESTRICT` FKs (redundant `fk_workout_sets_workout_exercise_id` removed), 23 `CHECK`s, 32 indexes (31 domain + `_prisma_migrations_pkey`) |

*(Next: **`P04`** — `READY`. Remember to verify `npm run db:seed` twice against live Docker PG16 for idempotency.)*

### Guardrails & Known Deferred Items
- **Always use `npx prisma migrate deploy` (not `prisma migrate dev`)** on this DB so SQL-only `CHECK` constraints, partial indexes, and `GIN pg_trgm` indexes are preserved.
- **`prisma/schema.prisma` parity check (optional reminder):** Confirm `map:` attributes on the 8 single FKs and 10 PKs match `migration.sql` via `prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma`. Also note `updated_at` currently uses `@default(now())` rather than `@updatedAt` — set `updatedAt` explicitly on updates unless changed.
- **`npm audit --omit=dev` (do NOT run `--force`):** 4 High advisories (`deepmerge-ts`, `effect`) come from CLI-only `@prisma/config` (under `prisma@6.19.3`). Running `npm audit fix --force` would trigger a breaking jump to Prisma 7 and `prisma@7.10.1` still pinned vulnerable `effect`. Keep Prisma pinned at `6.19.3` and document as build/CLI-time only.
- **Deferred minor fixes (handle cleanly before/during `P10`):**
  - Add `"testTimeout": 30000` in `test/jest-e2e.json` (`health.e2e-spec.ts` takes ~5.5s on Windows, exceeding Jest's 5s default).
  - Add server-side logging (`Logger.error` + `requestId`) for `>= 500` errors in `src/common/filters/global-exception.filter.ts` while keeping client response redacted.
  - Dedupe `code` vs. `errorCode` in `src/common/dto/error-response.dto.ts` (and map `503` to `SERVICE_UNAVAILABLE` rather than `INTERNAL_SERVER_ERROR`).
  - Handle Express 5 body-parser errors (`SyntaxError` / `PayloadTooLargeError`) as clean `400`/`413` JSON responses (cover in `test/security.e2e-spec.ts` at `P10`).
  - Verify dev-mode Swagger UI `/api/docs` under Helmet v8 default CSP (`script-src 'self'`).
- **Environment note:** Local Windows + WSL2 Docker Desktop is working; avoid running `docker compose down -v` unless intentionally wiping `everfit_pg_data`. Do not commit `.env`.
- **AI workflow evidence:** `ai_docs/AI_WORKFLOW.md` already logs **Example 4** (redundant FK + schema-to-migration drift caught during `P03`).

---

## 4. Files to Attach When Starting a New Chat

### Always attach (Core Source of Truth)
1. `APPLICATION_ROADMAP.md`
2. `ai_docs/DECISION_LOG.md`
3. `ai_docs/prompts/PROMPT_TRACKER.md`
4. This file (`ai_docs/HANDOFF_CONTEXT.md`)

### Attach based on the current phase
| Phase | Additional files to attach |
|---|---|
| **Phase 2 — Seed & Domain (`P04`)** | `application_docs/03_DATABASE_DESIGN/DATA_DICTIONARY.md`, `application_docs/04_API_DESIGN/API_SPECIFICATION.md`, `prisma/schema.prisma` |
| **Phase 3 — Workout Logging (`P05`–`P06`)** | `application_docs/04_API_DESIGN/API_SPECIFICATION.md`, `application_docs/03_DATABASE_DESIGN/ERD.md`, `prisma/schema.prisma` |
| **Phase 4 — Workout History (`P07`)** | `application_docs/04_API_DESIGN/API_SPECIFICATION.md`, `application_docs/03_DATABASE_DESIGN/INDEX_STRATEGY.md` |
| **Phase 5 — PR Engine (`P08`–`P09`)** | `application_docs/02_SYSTEM_DESIGN/SDD.md`, `application_docs/03_DATABASE_DESIGN/ERD.md`, `application_docs/04_API_DESIGN/API_SPECIFICATION.md` |
| **Phase 6 — Security & Perf (`P10`–`P11`)** | `application_docs/03_DATABASE_DESIGN/INDEX_STRATEGY.md`, `src/common/filters/global-exception.filter.ts`, benchmark logs / `EXPLAIN (ANALYZE, BUFFERS)` output |
| **Phase 7 — Final Acceptance (`P12`)** | `ai_docs/AI_WORKFLOW.md`, `ai_docs/AI_VERIFY.md`, `README.md`, test summary output |

---

## 5. What to Send for Code Review (After Cursor Finishes a Task)

When asking for a review, include:
1. **Prompt ID & current step** (e.g., *"Review `P04` — Seed script, UnitConversionModule, ExerciseCatalogModule, UTC date utils"*).
2. **`git status -u` and `git diff`** (focus on code, DTOs, services, migrations, and config — omit lockfiles unless checking new dependencies).
3. **Verification output** (`npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run test:e2e`, `grep` security check, plus task-specific checks like double-running `npm run db:seed` or `EXPLAIN (ANALYZE, BUFFERS)`).
4. **Any issues or AI mistakes encountered** (so they can be logged into `ai_docs/AI_WORKFLOW.md` and `PROMPT_TRACKER.md`).

---

## 6. Ready-to-Use Starter Prompt for a New Chat

```text
Act as the Senior Software Architect & Code Reviewer for my Everfit Workout Logging API assignment.
I have attached `APPLICATION_ROADMAP.md`, `ai_docs/DECISION_LOG.md`, `ai_docs/prompts/PROMPT_TRACKER.md`, and `ai_docs/HANDOFF_CONTEXT.md` (plus the spec files for the current phase).

Current prompt: [P04 — Name]
Current step: [e.g., Prepare Cursor implementation prompt / Review code generated by Cursor / Update AI_WORKFLOW.md]

Notes / Files attached:
[Paste git status, git diff, code, test output, or questions here]
```