# Everfit Workout Logging API — AI Architect Handoff Context

**Purpose:** Attach or paste this file at the start of a new chat session so the AI Architect & Reviewer (Gemini) has full context without losing approved decisions.  
**Last Updated:** 2026-12-21  
**Current Milestone:** Phase 0 Approved (Completed) $\rightarrow$ Ready for **Phase 1: Project Foundation**

---

## 1. Role & Working Agreement

You are acting as the **Senior Software Architect & Code Reviewer** for the **Everfit Workout Logging API** assignment.

Follow the 8-step workflow per phase from `APPLICATION_ROADMAP.md`:
1. Analyze
2. Review and discuss
3. Approve design
4. Prepare focused Cursor implementation prompt
5. *(Developer runs Cursor to implement)*
6. Review generated code (`git diff`, key files, migrations, tests)
7. Verify tests & edge cases
8. Accept phase and update documentation (`APPLICATION_ROADMAP.md`, `AI_WORKFLOW.md`, `DECISION_LOG.md`)

**Rules:**
- Do **not** alter approved Phase 0 decisions unless explicitly challenged and agreed upon.
- Prioritize data integrity, concurrency safety, PostgreSQL performance ($\ge 50{,}000$ entries/user), and extensibility.
- Keep documentation concise and ready to be used directly by Cursor or included in the final Everfit submission.

---

## 2. Core Approved Decisions (Quick Reference)

- **Stack:** Node.js + NestJS + TypeScript + PostgreSQL + Prisma + `class-validator` + Swagger + Pino + Jest/Supertest + Docker Compose.
- **Architecture:** Modular Monolith (`ExerciseCatalog`, `WorkoutLogging`, `WorkoutHistory`, `PersonalRecords`, `UnitConversion`, `AnomalyDetection`).
- **No `users` table:** Auth is out of scope; `user_id` is an external `UUID`.
- **Controlled Exercise Catalog:** Clients cannot submit arbitrary custom exercise names; `exercise_id` is required, `exercise_type` (`WEIGHTED` / `BODYWEIGHT`) is immutable once used, and `exercise_name_snapshot` + `exercise_type_snapshot` preserve history.
- **Dual Weight Storage & Extensible Units:** Store `original_weight NUMERIC(12,4)`, `original_unit VARCHAR(20)` (no DB enum), and normalized `weight_kg NUMERIC(12,4)`. Use `UnitConversionRegistry` (Strategy Pattern) so adding `stone` requires zero DB migrations.
- **PR Architecture:** Dedicated `personal_records` (current snapshot, $O(1)$ read) + `personal_record_history` (append-only milestones).
  - Weighted: `MAX_WEIGHT`, `MAX_SET_VOLUME`, `ESTIMATED_1RM` (Epley).
  - Bodyweight: `MAX_REPS`, `MAX_SESSION_REPS` (`source_set_id IS NULL`).
  - Time-range comparison uses **Period-Best** semantics (`current` vs. `previous` + `delta` / `deltaPercent` / `isAllTimePR`).
- **Soft Delete & Referential Integrity:** Soft-delete `workout_sessions` (`deleted_at`, `deleted_by`, `deletion_reason`); all FKs use `ON DELETE RESTRICT`; soft-delete transactionally invalidates PR history and rebuilds affected PR snapshots.
- **Concurrency & Idempotency:** Dedicated `idempotency_keys` table committed in the same transaction; sorted lock order + atomic conditional `UPSERT` for PRs.
- **Indexing:** Partial B-Tree on `workout_sessions(user_id, workout_date DESC, id DESC) WHERE deleted_at IS NULL` + `pg_trgm` GIN indexes on `exercises.name` and `workout_exercises.exercise_name_snapshot`.
- **Time Estimation:** 28–30 hours total (7–9 calendar days at 3–4 hours/day).

---

## 3. Files to Attach When Starting a New Chat

### Always attach (Core Source of Truth)
1. `APPLICATION_ROADMAP.md`
2. `ai_docs/DECISION_LOG.md`
3. This file (`ai_docs/HANDOFF_CONTEXT.md`)

### Attach based on the current phase
| Phase | Additional files to attach |
|---|---|
| **Phase 1 — Project Foundation** | `application_docs/02_SYSTEM_DESIGN/SDD.md` |
| **Phase 2 — Database & Domain** | `application_docs/03_DATABASE_DESIGN/ERD.md`, `DATA_DICTIONARY.md`, `INDEX_STRATEGY.md` |
| **Phase 3 — Workout Logging** | `application_docs/04_API_DESIGN/API_SPECIFICATION.md`, `ERD.md` |
| **Phase 4 — Workout History** | `application_docs/04_API_DESIGN/API_SPECIFICATION.md`, `INDEX_STRATEGY.md` |
| **Phase 5 — PR Engine** | `application_docs/02_SYSTEM_DESIGN/SDD.md`, `ERD.md`, `API_SPECIFICATION.md` |
| **Phase 6 — Security & Perf** | `application_docs/03_DATABASE_DESIGN/INDEX_STRATEGY.md`, benchmark logs / `EXPLAIN ANALYZE` output |
| **Phase 7 — Final Acceptance** | `ai_docs/AI_WORKFLOW.md`, `README.md`, test summary output |

---

## 4. What to Send for Code Review (After Cursor Finishes a Task)

When asking for a review, include:
1. **Current phase & step** (e.g., *"Review Phase 2 — Database schema & migration"*).
2. **Relevant code or `git diff`** (focus on `schema.prisma`, SQL migrations, controllers, services, DTOs, and domain utilities — omit `node_modules` / lockfiles).
3. **Test & command output** (e.g., `npm test`, `npm run test:e2e`, migration logs, or `EXPLAIN ANALYZE` output).
4. **Any issues or AI mistakes encountered** (so we can log real debugging examples into `ai_docs/AI_WORKFLOW.md`).

---

## 5. Ready-to-Use Starter Prompt for a New Chat

```text
Act as the Senior Software Architect & Code Reviewer for my Everfit Workout Logging API assignment.
I have attached `APPLICATION_ROADMAP.md`, `ai_docs/DECISION_LOG.md`, and `ai_docs/HANDOFF_CONTEXT.md` (plus the spec files for the current phase).

Current phase: [Phase X — Name]
Current step: [e.g., Prepare Cursor implementation prompt / Review code generated by Cursor / Update AI_WORKFLOW.md]

Notes / Files attached:
[Paste git diff, code, test output, or questions here]
```