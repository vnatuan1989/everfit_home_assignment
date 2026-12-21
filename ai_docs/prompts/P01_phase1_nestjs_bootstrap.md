# P01: NestJS Bootstrap, Strict TypeScript, ESLint Naming Rules & Env Validation

- **Phase:** Phase 1 — Project Foundation (Part 1/2)
- **Depends On:** `P00` (`.cursor/rules/` present)
- **Status:** `READY`
- **Target Commit Message:** `chore: initialize nestjs project with strict ts, naming lint rules, and env validation`

## 1. Objective
Initialize a clean NestJS + TypeScript project directly in the repository root **without overwriting** existing `ai_docs/`, `application_docs/`, or `README.md`. Configure strict TypeScript, Prettier, ESLint with naming-convention enforcement, and fail-fast environment validation.

## 2. Reference Context
- `@.cursor/rules/00-project-context.mdc`
- `@.cursor/rules/01-nestjs-coding-conventions.mdc`
- `@.cursor/rules/03-security-hardening.mdc`
- `@ai_docs/DECISION_LOG.md`

## 3. Allowed Files (Strict Scope)
Create or update ONLY:
- `package.json`, `package-lock.json`
- `tsconfig.json`, `tsconfig.build.json`
- `nest-cli.json`
- `eslint.config.mjs` (or `.eslintrc.js` if Nest version requires it — explain choice)
- `.prettierrc`
- `.gitignore` (**merge** Node/NestJS/dist/coverage/`.env`/`.env.*` except `.env.example` — preserve existing entries)
- `.env.example`
- `src/main.ts`
- `src/app.module.ts`
- `src/config/env.validation.ts`
- `src/config/app-config.module.ts`
- `src/config/app-config.service.ts`
- `src/config/env.validation.spec.ts`
- `ai_docs/prompts/PROMPT_TRACKER.md` (update `P01` status to `REVIEW` only)

**DO NOT MODIFY:** `README.md`, `application_docs/`, `ai_docs/DECISION_LOG.md`, `ai_docs/AI_WORKFLOW.md`, `ai_docs/HANDOFF_CONTEXT.md`.

## 4. Requirements & Acceptance Criteria
- [ ] Use `npm` and commit `package-lock.json`. Prefer current stable NestJS LTS (`@nestjs/*`), TypeScript 5.x, Jest, `class-validator`, `class-transformer`, `@nestjs/config`.
- [ ] `package.json` scripts include: `build`, `start`, `start:dev`, `start:prod`, `lint`, `format`, `typecheck` (`tsc --noEmit`), `test`, `test:e2e`.
- [ ] `tsconfig.json` enables `strict: true`, `noImplicitAny: true`, `noUncheckedIndexedAccess: true`, `forceConsistentCasingInFileNames: true`, `noFallthroughCasesInSwitch: true`.
- [ ] ESLint configures `@typescript-eslint/naming-convention` enforcing:
  - `class`, `interface`, `typeAlias`, `enum` → `PascalCase`
  - `function`, `method`, `parameter`, `classProperty` (allow `UPPER_CASE` for readonly static/constants and decorators/leading `_` for unused) → `camelCase`
  - `enumMember` → `UPPER_CASE`
  - Variables → `camelCase` or `UPPER_CASE`
- [ ] Env validation (`src/config/env.validation.ts`) validates with `class-validator` (`NODE_ENV`, `PORT`, `DATABASE_URL`, `LOG_LEVEL`, `CORS_ORIGINS`, `BODY_LIMIT`, `MAX_EXERCISES_PER_SESSION`, `MAX_SETS_PER_EXERCISE`, `DEFAULT_PAGE_LIMIT`, `MAX_PAGE_LIMIT`, `RATE_LIMIT_TTL_MS`, `RATE_LIMIT_MAX`). Fail fast with explicit error message if required vars are missing or malformed (e.g., invalid `DATABASE_URL` protocol or out-of-range `PORT`).
- [ ] Provide typed `AppConfigService` exposing validated configuration (no raw `process.env` reads elsewhere).
- [ ] `.env.example` contains placeholder values ONLY (e.g., `DATABASE_URL=postgresql://everfit:change_me_local_only@127.0.0.1:5432/everfit_workout?schema=public`).
- [ ] Unit tests in `src/config/env.validation.spec.ts` test valid env, missing `DATABASE_URL`, invalid `PORT`, and invalid `NODE_ENV`.

## 5. Security Checklist
- [ ] No real secrets or `.env` committed; `.env` is explicitly in `.gitignore`.
- [ ] No `postinstall` or suspicious third-party packages.
- [ ] Strict TypeScript and ESLint naming rules enabled without `@ts-ignore` / `eslint-disable`.
- [ ] `npm audit --omit=dev` inspected and any High/Critical issues reported.

## 6. Verification Gate
Run and report exact output:
- `npm run lint`
- `npm run typecheck`
- `npm test`
- `npm run build`
- `npm audit --omit=dev`
- `git status`