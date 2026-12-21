# P02: Docker Compose, Hardened Dockerfile, Prisma Base, Pino Logging, Global Security & Health Endpoint

- **Phase:** Phase 1 — Project Foundation (Part 2/2)
- **Depends On:** `P01` (`DONE`)
- **Status:** `TODO`
- **Target Commit Message:** `feat: add docker compose, prisma module, pino logging, exception filter, and health check`

## 1. Objective
Add production-minded runtime foundation: hardened multi-stage `Dockerfile`, local PostgreSQL 16 `docker-compose.yml`, Prisma lifecycle module (stub schema ready for Phase 2), structured Pino logging with redaction, `helmet`, env-based CORS, strict global `ValidationPipe`, safe global exception filter, Swagger docs, and `GET /health` with DB connectivity check.

## 2. Reference Context
- `@.cursor/rules/01-nestjs-coding-conventions.mdc`
- `@.cursor/rules/02-database-prisma-postgres.mdc`
- `@.cursor/rules/03-security-hardening.mdc`
- `@application_docs/04_API_DESIGN/API_SPECIFICATION.md`

## 3. Allowed Files (Strict Scope)
- `Dockerfile`, `.dockerignore`, `docker-compose.yml`
- `prisma/schema.prisma` (datasource + generator ONLY; models belong to `P03`)
- `src/infrastructure/prisma/prisma.module.ts`
- `src/infrastructure/prisma/prisma.service.ts`
- `src/common/filters/global-exception.filter.ts`
- `src/common/interceptors/request-id.interceptor.ts` (or via `nestjs-pino` genReqId)
- `src/common/dto/error-response.dto.ts`
- `src/common/logger/logger.module.ts`
- `src/health/health.module.ts`, `src/health/health.controller.ts`, `src/health/health.service.ts`
- `src/main.ts`, `src/app.module.ts`
- `package.json`, `package-lock.json` (ONLY approved packages: `@prisma/client`, `prisma`, `nestjs-pino`, `pino-http`, `pino-pretty` [dev], `helmet`, `@nestjs/swagger`, `swagger-ui-express`, `supertest`, `@types/supertest` [dev])
- `test/jest-e2e.json`, `test/health.e2e-spec.ts`
- `src/common/filters/global-exception.filter.spec.ts`
- `ai_docs/prompts/PROMPT_TRACKER.md` (set `P02` to `REVIEW` only)

## 4. Requirements & Acceptance Criteria
- [ ] **Docker:**
  - `Dockerfile`: multi-stage (`builder` + `runner`), pinned `node:22-alpine`, `npm ci`, non-root `USER node`, minimal runtime layers.
  - `.dockerignore`: excludes `.git`, `.env`, `.env.*` (except `.env.example`), `node_modules`, `dist`, `coverage`, `ai_docs`, `application_docs`.
  - `docker-compose.yml`: `postgres:16-alpine` with named volume, healthcheck (`pg_isready`), host port bound to `127.0.0.1:${DB_PORT:-5432}:5432`, credentials from env (with clear local-only defaults warning or required vars). App service depends on healthy `postgres`.
- [ ] **Prisma:** `PrismaService` extends `PrismaClient`, connects in `onModuleInit`, disconnects in `onModuleDestroy`, exposes `checkHealth()` using tagged-template ``this.$queryRaw`SELECT 1` `` (NO `$queryRawUnsafe`).
- [ ] **Logging:** Pino structured JSON logging in production (`pino-pretty` only when `NODE_ENV=development`), generates/propagates safe `X-Request-Id` header, redacts `req.headers.authorization`, `req.headers.cookie`, `res.headers["set-cookie"]`.
- [ ] **HTTP Security (`src/main.ts`):**
  - `helmet()` enabled.
  - JSON body parser limit read from `AppConfigService` (default `1mb`).
  - CORS restricted to `CORS_ORIGINS` allowlist from config (disable `*` with credentials).
  - Global `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true, transformOptions: { enableImplicitConversion: false } })`.
  - Enable shutdown hooks (`app.enableShutdownHooks()`).
- [ ] **Global Exception Filter:** Returns consistent JSON error envelope matching `API_SPECIFICATION.md` (`statusCode`, `errorCode`, `message`, `details`, `requestId`, `timestamp`, `path`). Never leaks stack traces, SQL errors, or Prisma internals when `statusCode >= 500`.
- [ ] **Health Check:** `GET /health` returns HTTP `200` `{ status: 'ok', database: 'up', timestamp }` when DB is reachable, and HTTP `503` `{ status: 'error', database: 'down', timestamp }` when DB ping fails (without exposing DB error details).
- [ ] **Swagger:** Mounted at `/api/docs` (disable or note env toggle when `NODE_ENV=production`).
- [ ] **Tests:** Unit tests for `GlobalExceptionFilter` (verifying 500 hides internal details/stack trace and 400 preserves validation messages). E2E test for `GET /health` verifying `200` and security headers (e.g., `x-content-type-options: nosniff`).

## 5. Security Checklist
- [ ] Runtime container runs as non-root (`USER node`); verify with `docker compose exec app whoami` if Docker is available.
- [ ] `postgres` port bound to `127.0.0.1` only.
- [ ] No `$queryRawUnsafe`, no `eval`, no raw stack traces returned to clients.
- [ ] `x-request-id` validated/length-capped if echoed from incoming client header (prevent header/log injection).

## 6. Verification Gate
- `npm run lint`
- `npm run typecheck`
- `npm test`
- `npm run build`
- `docker compose up -d postgres` + `npx prisma generate` + `npm run test:e2e` (if Docker is running locally)
- `git status` & `git diff --stat`