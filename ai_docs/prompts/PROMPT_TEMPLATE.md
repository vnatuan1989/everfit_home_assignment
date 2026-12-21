# <PROMPT_ID>: <Short Title>

- **Phase:** Phase X — <Name>
- **Depends On:** `<Previous ID>` (`DONE`)
- **Status:** `READY`
- **Target Commit Message:** `<type>: <concise summary>`

## 1. Objective
<1–3 sentences describing exact deliverables.>

## 2. Reference Context (Read Before Editing)
- `@ai_docs/DECISION_LOG.md`
- `@application_docs/...`

## 3. Allowed Files (Strict Scope)
Only create or modify these paths:
- `<path/to/file-1>`
- `<path/to/dir/*>`

**DO NOT MODIFY:** `README.md`, `ai_docs/` (except tracker status to `REVIEW`), `application_docs/`, already-applied migrations, or any file outside Allowed Files.

## 4. Requirements & Acceptance Criteria
- [ ] <Specific functional requirement>
- [ ] <Specific naming convention check: PascalCase classes, camelCase methods/props, kebab-case files, snake_case DB>
- [ ] <Specific edge case>

## 5. Security Checklist (Must Pass)
- [ ] No hardcoded secrets / passwords / keys
- [ ] No `$queryRawUnsafe`, `$executeRawUnsafe`, dynamic SQL concatenation, `eval`, `new RegExp(userInput)`, or shell execution
- [ ] Input validated strictly via DTO (`whitelist: true`, `forbidNonWhitelisted: true`) & bounds enforced
- [ ] No stack trace / internal error leakage
- [ ] Only explicitly approved dependencies added
- [ ] Every query scoped by `userId` where applicable

## 6. Verification Gate (Run & Paste Exact Output)
- `npm run lint`
- `npm run typecheck`
- `npm test`
- `npm run build`
- `git status` & `git diff --stat`

## 7. Handoff Back to Reviewer
Update `<PROMPT_ID>` in `ai_docs/prompts/PROMPT_TRACKER.md` to `REVIEW` and summarize:
1. Files created/modified.
2. Packages installed (exact versions).
3. Command outputs & any warnings.
4. Security self-check results.