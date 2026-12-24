# Everfit Workout Logging API

REST API for logging workouts, browsing history, and tracking personal records. The service is a NestJS modular monolith: one process, one PostgreSQL 16 database, and explicit module boundaries for catalog, logging, history, personal records, unit conversion, and anomaly detection.

Authentication is out of scope. Clients pass an external `userId` UUID on the API contract. Exercise names come only from the controlled catalog; clients cannot create custom exercises. Workout records are soft-deleted.

## Architecture

| Layer | Choice |
|---|---|
| Runtime | Node.js, NestJS 11, TypeScript 5.9 (`strict`) |
| Persistence | Prisma 6, PostgreSQL 16 with `pg_trgm` |
| Numeric math | `decimal.js` (`ROUND_HALF_UP`) |
| Abuse controls | `@nestjs/throttler`, Helmet, explicit CORS, JSON body limit |
| Docs / tests | Swagger (non-production), Jest + Supertest |

```
src/
  config/                 fail-fast env validation
  health/                 GET /health and GET /api/v1/health
  infrastructure/prisma/  PrismaService
  common/                 exception filter, request id, logger
  modules/
    exercise-catalog/
    unit-conversion/
    workout-logging/
    workout-history/
    personal-records/
    anomaly-detection/
prisma/                   schema, SQL migration, catalog seed
scripts/                  50K+ benchmark seed / EXPLAIN / cleanup
test/                     E2E suites against live PostgreSQL 16
ai_docs/                  ADRs, verification log, prompt tracker
application_docs/         requirements, SDD, ERD, API spec, performance notes
```

## Prerequisites

- Node.js `>=20.19.0`
- Docker Compose
- npm

Copy the example environment file before any local or Compose run:

```bash
cp .env.example .env
```

`.env` is gitignored. The values in `.env.example` are local-only placeholders.

## Docker Compose quick start

Compose services: `postgres` (`postgres:16-alpine`, host `127.0.0.1:5432`) and `app` (host `127.0.0.1:3000`). The production runner image installs production dependencies only (`npm ci --omit=dev`) and does not include the Prisma CLI, so generate, migrate, and seed run from the host against the published Postgres port.

```bash
docker compose up -d postgres
npm install
npx prisma generate
npx prisma migrate deploy
npm run db:seed
docker compose up -d --build app
```

Then:

```bash
curl -s http://127.0.0.1:3000/health
curl -s http://127.0.0.1:3000/api/v1/exercises
```

Compose interpolates host `.env` values. `.env.example` sets `NODE_ENV=development`, which would start the production image in development mode and fail because `pino-pretty` is a devDependency omitted by `npm ci --omit=dev`. For a production smoke, override the host value:

```bash
# PowerShell
$env:NODE_ENV = "production"
docker compose up -d --build app
```

With `NODE_ENV=production`, `/api/docs` returns `404`. The container runs as `USER node` (`uid=1000`).

Stop the API container with `docker compose stop app`. Postgres data lives in the `everfit_pg_data` volume.

## Local development

Start only PostgreSQL, install dependencies, generate the Prisma client, apply migrations, seed the catalog, then run the Nest watcher:

```bash
docker compose up -d postgres
npm install
npx prisma generate
npx prisma migrate deploy
npm run db:seed
npm run start:dev
```

Local `.env` uses `DATABASE_URL=...@127.0.0.1:5432/...`. `PrismaService` injects `AppConfigService.databaseUrl` instead of reading `process.env.DATABASE_URL` at runtime. That keeps `@nestjs/config` as the single validated source after `excludeExtraneousValues: true` drops the original `DATABASE_URL` key. Standalone Prisma CLI commands (`npx prisma migrate deploy`, `npm run db:seed`) still read `.env` or the shell environment.

Swagger UI is available at `http://127.0.0.1:3000/api/docs` when `NODE_ENV` is not `production`.

## Environment variables

These names and defaults match `.env.example` and `src/config/env.validation.ts`. Startup fails if a required value is missing or invalid.

| Variable | Example / default | Notes |
|---|---|---|
| `NODE_ENV` | `development` | `development`, `production`, or `test` |
| `PORT` | `3000` | Integer `1`–`65535` |
| `DATABASE_URL` | `postgresql://everfit:change_me_local_only@127.0.0.1:5432/everfit_workout?schema=public` | `postgresql://` or `postgres://` only |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent` |
| `CORS_ORIGINS` | `http://localhost:3000` | Comma-separated `http(s)` origins; `*` is rejected |
| `BODY_LIMIT` | `1mb` | Size string such as `1mb`; oversized bodies return `413 PAYLOAD_TOO_LARGE` |
| `MAX_EXERCISES_PER_SESSION` | `50` | Integer `>= 1` |
| `MAX_SETS_PER_EXERCISE` | `50` | Integer `>= 1` |
| `DEFAULT_PAGE_LIMIT` | `20` | Must be `<= MAX_PAGE_LIMIT` |
| `MAX_PAGE_LIMIT` | `100` | Capped at `100` |
| `RATE_LIMIT_TTL_MS` | `60000` | Throttler window in milliseconds |
| `RATE_LIMIT_MAX` | `100` | Requests per window; excess returns `429 RATE_LIMIT_EXCEEDED` |

Compose injects the same application variables into `app` and points `DATABASE_URL` at host `postgres:5432`.

## API endpoints

All workout, catalog, history, and personal-record routes live under `/api/v1`. Health is also exposed at the unversioned path used by container probes.

| Method | Path | Success | Notes |
|---|---|---|---|
| `GET` | `/health` | `200` | Unthrottled. `503` when PostgreSQL ping fails. |
| `GET` | `/api/v1/health` | `200` | Same handler as `/health`. |
| `GET` | `/api/v1/exercises` | `200` | Optional `search`, `muscleGroup`, `exerciseType`. |
| `GET` | `/api/v1/muscle-groups` | `200` | Active muscle groups. |
| `POST` | `/api/v1/workouts` | `201` | Optional `Idempotency-Key`. Replay sets `X-Idempotency-Replay: true`. |
| `GET` | `/api/v1/users/:userId/workouts` | `200` | History filters, `kg`/`lb` display, cursor pagination. |
| `GET` | `/api/v1/users/:userId/personal-records` | `200` | Current snapshots. Empty result: `records: null`. |
| `GET` | `/api/v1/users/:userId/personal-records/history` | `200` | Requires `exerciseId`. |
| `GET` | `/api/v1/users/:userId/personal-records/compare` | `200` | Period-best across two date ranges. |
| `DELETE` | `/api/v1/workouts/:sessionId` | `200` | Soft delete plus transactional PR rebuild. |
| `GET` | `/api/docs` | `200` | Swagger UI when `NODE_ENV` is not `production`; `404` in production. |

Example create:

```bash
curl -s -X POST http://127.0.0.1:3000/api/v1/workouts \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: demo-workout-001" \
  -d "{
    \"userId\": \"dddddddd-0000-4000-8000-000000000001\",
    \"workoutDate\": \"2026-12-23T08:00:00.000Z\",
    \"exercises\": [
      {
        \"exerciseCode\": \"BARBELL_BENCH_PRESS\",
        \"sets\": [{ \"reps\": 8, \"weight\": 100, \"unit\": \"kg\" }]
      }
    ]
  }"
```

Full request/response contracts, query parameters, and error codes are in [`application_docs/04_API_DESIGN/API_SPECIFICATION.md`](application_docs/04_API_DESIGN/API_SPECIFICATION.md).

## Engineering guarantees

- **Idempotency.** Optional `Idempotency-Key` (1–128 chars, `/^[A-Za-z0-9._:-]+$/`). The server stores a canonical SHA-256 payload hash and compares it with `timingSafeEqual`. Same key and payload replay the original `201`. Same key and a different payload return `409 IDEMPOTENCY_KEY_PAYLOAD_MISMATCH`. An in-flight key returns `409 IDEMPOTENCY_KEY_IN_PROGRESS`.
- **Units.** Supported units are `kg` and `lb`. Each set stores `original_weight`, `original_unit`, and normalized `weight_kg`.
- **Personal records.** Weighted exercises track `MAX_WEIGHT`, `MAX_SET_VOLUME`, and `ESTIMATED_1RM`. Bodyweight exercises track `MAX_REPS` and `MAX_SESSION_REPS`. Ties keep the earlier achievement. Snapshots and history update in the same write transaction as the workout.
- **Soft delete.** `DELETE` keeps session, exercise, set, and PR history rows, sets `deleted_at`, invalidates history sourced from that session, and rebuilds affected snapshots. Lock order is `personal_records` first (`exercise_id ASC`, `metric_type ASC`), then `workout_sessions` with `FOR NO KEY UPDATE` and a `deleted_at` re-check.
- **Anomaly detection.** Non-blocking flags written with the workout: `WEIGHT_SPIKE`, `EXCESSIVE_SETS`, `EXCESSIVE_REPS`, `HIGH_FREQUENCY_LOGGING`. Detection does not reject the write.
- **Rate limiting and payload size.** Default `100` requests per `60000` ms. Health routes skip the throttler. Oversized JSON returns `413 PAYLOAD_TOO_LARGE`.

## Verification, tests, and benchmarks

```bash
npm run lint
npx eslint "scripts/**/*.ts"
npm run typecheck
npm test
npm run test:e2e
npm run build
```

Measured on this repository after `P11`:

| Suite | Count |
|---|---|
| Unit | `23` suites / `105` tests |
| E2E | `8` suites / `55` tests |

Benchmark commands (require a migrated, seeded PostgreSQL 16 instance):

```bash
npm run bench:seed
npm run bench:explain
npm run bench:cleanup
```

The `P11` generator wrote `5,012` sessions, `15,036` exercises, and `60,144` sets under the `bbbbbbbb-...` UUID namespace. Live `EXPLAIN (ANALYZE, BUFFERS)` plans are in [`application_docs/03_DATABASE_DESIGN/PERFORMANCE_NOTES.md`](application_docs/03_DATABASE_DESIGN/PERFORMANCE_NOTES.md). Always run `npm run bench:cleanup` after a benchmark so the database returns to catalog-only rows.

E2E suites clean their own `550e8400-...` and `cccccccc-...` rows. Do not leave benchmark or smoke data in a shared local database.

## Known caveats

- `npm audit --omit=dev` currently reports **4 High** advisories in CLI-only `@prisma/config` transitive packages (`deepmerge-ts`, `effect`). Those packages are not on the runtime API path. `npm audit fix --force` was rejected because it would force a breaking Prisma major upgrade; see ADR-16.
- `workout_sessions` has no `(user_id, created_at)` index. The high-frequency anomaly `COUNT(*)` therefore sequential-scans the table. The future index `idx_ws_user_created_at_active` is documented and was not applied in this assignment.
- Benchmark timings in `PERFORMANCE_NOTES.md` were measured on local Windows Docker, not a dedicated machine. Plan shape, chosen indexes, and buffer counts are the durable evidence; absolute milliseconds will move.

## Documentation

- [`AI_WORKFLOW.md`](AI_WORKFLOW.md)
- [`ai_docs/prompts/PROMPT_TRACKER.md`](ai_docs/prompts/PROMPT_TRACKER.md)
- [`ai_docs/DECISION_LOG.md`](ai_docs/DECISION_LOG.md)
- [`application_docs/04_API_DESIGN/API_SPECIFICATION.md`](application_docs/04_API_DESIGN/API_SPECIFICATION.md)
- [`application_docs/03_DATABASE_DESIGN/PERFORMANCE_NOTES.md`](application_docs/03_DATABASE_DESIGN/PERFORMANCE_NOTES.md)