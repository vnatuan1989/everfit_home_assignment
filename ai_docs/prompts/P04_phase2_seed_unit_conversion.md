# P04: Idempotent Seed Script, Unit Conversion Engine, Exercise Catalog Service & UTC Date Utils

- **Phase:** Phase 2 — Seed Data & Core Domain Foundations
- **Depends On:** `P03` (`DONE`, commit `cac16da`)
- **Status:** `READY`
- **Target Commit Message:** `feat(catalog): add idempotent seed script, extensible unit conversion, and utc date utils`

## 1. Objective
Implement the controlled exercise catalog seed script (idempotent via `upsert` on unique `code`, verified twice against live local PostgreSQL 16), the extensible `UnitConversionModule` using Strategy/Registry pattern (`kg`, `lb`, ready for `stone` with zero DB migrations) backed by `decimal.js`, a read-only `ExerciseCatalogModule`, and deterministic UTC date utilities.

## 2. Reference Context (Read First)
- `@.cursor/rules/00-project-context.mdc`
- `@.cursor/rules/01-nestjs-coding-conventions.mdc`
- `@.cursor/rules/02-database-prisma-postgres.mdc`
- `@.cursor/rules/03-security-hardening.mdc`
- `@.cursor/rules/04-testing-and-quality.mdc`
- `@ai_docs/DECISION_LOG.md` (especially ADR-04, ADR-07, ADR-08, ADR-17)
- `@prisma/schema.prisma`
- `@application_docs/03_DATABASE_DESIGN/DATA_DICTIONARY.md`
- `@application_docs/04_API_DESIGN/API_SPECIFICATION.md`

## 3. Allowed Files (Strict Scope)
Create or modify ONLY:
- `package.json`, `package-lock.json` (add `decimal.js`; check first if `ts-node` is already installed — only add `ts-node` to `devDependencies` if missing; add `"db:seed"` script and optional `"prisma": { "seed": ... }` config)
- `prisma/seed.ts`
- `prisma/seed-data.ts` (static catalog definitions reusable in unit tests)
- `src/modules/unit-conversion/*` (module, service, registry, strategy interface, `kg` & `lb` strategies, unit specs)
- `src/modules/exercise-catalog/*` (module, service, types/DTOs, unit specs — controller ONLY if explicitly defined in `API_SPECIFICATION.md`)
- `src/common/utils/utc-date.util.ts` and `src/common/utils/utc-date.util.spec.ts`
- `src/app.module.ts` (register `UnitConversionModule` and `ExerciseCatalogModule`)
- `ai_docs/prompts/PROMPT_TRACKER.md` (update `P04` status to `REVIEW` only)

**DO NOT MODIFY:** `prisma/schema.prisma`, `prisma/migrations/*`, `README.md`, `application_docs/`, `Dockerfile`, `docker-compose.yml`, `src/config/*`, `src/common/filters/*`, `src/common/interceptors/*`, or `src/health/*`.

## 4. Requirements & Acceptance Criteria
- [ ] **Exact Decimal Math (`decimal.js`):**
  - Use `Decimal` for all conversions (no raw JS float math). Avoid mutating global `Decimal` config; pass rounding explicitly (`.toDecimalPlaces(4, Decimal.ROUND_HALF_UP)`).
  - Exact factor: `1 lb = 0.45359237 kg`. Store/normalize `weight_kg` to 4 decimal places (`NUMERIC(12,4)`).
  - Provide both `toKg(value, unit)` and display helper `fromKg(weightKg, targetUnit, decimals)` plus `normalizeUnit(unit)` and `getSupportedUnits()`.
- [ ] **Strategy/Registry Pattern (`UnitConversionModule`):**
  - Store strategies in a `Map<string, UnitConversionStrategy>` (NEVER a plain object `{}` indexed by user input — prevents prototype pollution with `__proto__`, `constructor`, `toString`).
  - Normalize unit safely (`trim().toLowerCase()`). Reject empty/whitespace/unknown units with `BadRequestException` listing supported units.
  - Register `kg` and `lb` by default; expose `registerStrategy(strategy)` so new units (e.g., `stone`) can be added without modifying service logic or DB schema.
  - Reject `NaN`, `Infinity`, `-Infinity`, negative numbers, and invalid numeric strings with `BadRequestException`.
  - Unit tests must cover: `kg -> kg`, `lb -> kg` precision, `kg -> lb` round-trip, runtime registration of a custom `stone` strategy (`1 st = 6.35029318 kg`), prototype-pollution keys (`__proto__`, `constructor`), and invalid/empty/negative/`NaN`/`Infinity` inputs.
- [ ] **Idempotent Seed Script (`prisma/seed.ts` + `prisma/seed-data.ts`):**
  - Seed realistic muscle groups (Chest, Back, Quads, Hamstrings, Glutes, Shoulders, Biceps, Triceps, Core, Calves, Forearms) and controlled exercises covering both `WEIGHTED` (e.g., Barbell Bench Press, Back Squat, Deadlift, Overhead Press, Barbell Row) and `BODYWEIGHT` (e.g., Pull-Up, Push-Up, Dip, Hanging Leg Raise).
  - Every exercise maps to **exactly 1 `PRIMARY`** muscle group and optional `SECONDARY` muscle groups (matches `uq_exercise_primary_muscle` and `chk_exercise_muscle_groups_role`).
  - Respect DB column limits & `CHECK` constraints (`code` <= 50, `name` <= 100/150, `exercise_type IN ('WEIGHTED', 'BODYWEIGHT')`, `role IN ('PRIMARY', 'SECONDARY')`). Add a unit test validating `prisma/seed-data.ts` invariants.
  - Run idempotent `upsert` on unique `code` (`muscle_groups`, `exercises`) and composite PK `(exerciseId, muscleGroupId)` (`exercise_muscle_groups`) inside `prisma.$transaction()`. Explicitly pass `updatedAt: new Date()` in `update` branches (per ADR-17: schema uses `DEFAULT NOW()` instead of `@updatedAt`). Always call `prisma.$disconnect()` in `finally`.
- [ ] **UTC Date Utils (`src/common/utils/utc-date.util.ts`):**
  - Parse ISO-8601 strings strictly: reject invalid calendar rollovers (e.g., `2026-02-31`), non-ISO formats, and strings missing explicit timezone designator (`Z` or `±HH:MM`) if required by `API_SPECIFICATION.md`. Return UTC `Date`.
  - Provide deterministic boundary helpers (`startOfUtcDay`, `endOfUtcDay` or exclusive `nextUtcDayStart`) and unit tests using fixed timestamps (no `Date.now()`).
- [ ] **ExerciseCatalogModule:**
  - Provide read-only lookup methods needed by `P05`–`P07` (e.g., `findActiveByIds`, `findActiveByCode`, `searchActive` by partial name and optional muscle group/type) using Prisma query builders or parameterized `$queryRaw` only.
  - If `API_SPECIFICATION.md` specifies a catalog GET endpoint (e.g., `/api/v1/exercises` or `/api/v1/muscle-groups`), implement the controller with strict DTO validation, Swagger decorators, and safe pagination caps (`AppConfigService`); otherwise keep it service-only and note that clearly in your handoff summary.
  - Note: do NOT leak internal DB errors or allow unbounded `limit`.

## 5. Security Checklist
- [ ] No hardcoded credentials or connection strings in `prisma/seed.ts` or tests (read `DATABASE_URL` from environment only).
- [ ] Zero `$queryRawUnsafe`, `$executeRawUnsafe`, dynamic SQL string concatenation, or `new RegExp(userInput)`.
- [ ] Prototype-pollution safe `Map` lookup in `UnitConversionRegistry`.
- [ ] Escape or safely parameterize any partial-match string query (Prisma `contains` with `mode: 'insensitive'` or parameterized `ILIKE`).
- [ ] Only minimal dependencies added (`decimal.js`, plus `ts-node` only if missing). Check `npm audit --omit=dev` without running `--force`.

## 6. Verification Gate (Run & Paste Exact Output)
- `npm run lint`
- `npm run typecheck`
- `npm test`
- `npm run build`
- `DATABASE_URL="postgresql://everfit:change_me_local_only@127.0.0.1:5432/everfit_workout?schema=public" npm run db:seed` (run **TWICE** consecutively to prove idempotency!)
- `docker compose exec -T postgres psql -U everfit -d everfit_workout -c "SELECT 'muscle_groups' AS tbl, COUNT(*) FROM muscle_groups UNION ALL SELECT 'exercises', COUNT(*) FROM exercises UNION ALL SELECT 'exercise_muscle_groups', COUNT(*) FROM exercise_muscle_groups UNION ALL SELECT 'primary_mappings', COUNT(*) FROM exercise_muscle_groups WHERE role = 'PRIMARY';"`
- `grep -rnEi "queryRawUnsafe|executeRawUnsafe|new RegExp\(|eval\(|Function\(" src/ prisma/ || echo "(clean - no matches)"`
- `git status -u`