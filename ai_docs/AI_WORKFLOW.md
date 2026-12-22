# AI Workflow & Critical Evaluation

## 1. AI Tools and Responsibilities

AI tools were used as engineering assistants throughout the assignment.

| Tool | Purpose |
|---|---|
| ChatGPT | Requirement analysis, business-rule clarification, architecture and database design, trade-off analysis, test planning, debugging support, and documentation |
| Cursor | Code generation, implementation assistance, and refactoring |
| Git | Version control and tracking iterative development |
| Docker | Local development environment and integration testing |

AI-generated outputs were treated as proposals. Architectural and business decisions were reviewed before implementation.

## 2. Critical Evaluation of AI Suggestions

### Example 1: Unrestricted Custom Exercise Input

**Initial AI suggestion**

Allow users to enter custom exercise names in addition to selecting exercises from a predefined catalog.

**Developer's challenge**

Unrestricted exercise names can create inconsistent records. The same exercise may be stored under different names, resulting in fragmented statistics, unreliable PR calculations, and difficulties managing exercises across coaches and clients.

**Final decision**

Use a Controlled Exercise Catalog. Workout exercises must reference an existing `exercise_id`. Custom exercise creation by clients is outside the initial scope.

An exercise name snapshot is also stored to preserve historical display information when catalog names change.

**Impact**

Improved data consistency, reliable exercise aggregation, and better future support for coach-managed exercise catalogs.

### Example 2: Calculating PR on Demand

**Initial AI suggestion**

Calculate Personal Records directly from workout set records whenever a PR is requested, without maintaining dedicated PR tables.

**Developer's challenge**

Repeatedly aggregating workout records for frequently accessed PR queries is not the preferred read strategy. The system also needs to preserve PR progression and efficiently recover the current PR when its source workout is deleted.

**Final decision**

Maintain two dedicated tables:

- `personal_records`: stores the current best PR snapshot.
- `personal_record_history`: stores historical PR achievements.

The current snapshot is updated transactionally when a new PR is achieved.

**Impact**

Reduced repeated aggregation for PR reads, improved query efficiency, and support for historical PR tracking.

### Example 3: Soft Delete and Data Integrity

**Initial design gap**

Workout deletion behavior had not been fully defined.

**Developer's challenge**

Physical deletion can remove historical workout information and leave derived PR data inconsistent.

**Final decision**

Use soft deletion for workout sessions. Keep their exercises and sets, preserve PR history, and invalidate or recalculate the current PR snapshot when its source session is deleted.

**Impact**

Improved data traceability and consistency between workout records and derived PR data.

### Example 4: Redundant Foreign Key and Schema-to-Migration Drift (P03)

**Initial AI output**

During database schema implementation (`P03`), Cursor generated a custom SQL migration (`migration.sql`) that contained:

- A single-column foreign key `fk_workout_sets_workout_exercise_id` on `workout_sets(workout_exercise_id)` alongside the composite foreign key `fk_set_exercise_session` on `workout_sets(workout_exercise_id, workout_session_id) -> workout_exercises(id, workout_session_id)`, even though `fk_workout_sets_workout_exercise_id` did not exist in `prisma/schema.prisma`.
- Custom `fk_...` and `pk_...` constraint names in `migration.sql` while 8 single-column foreign keys and all 10 primary keys in `prisma/schema.prisma` omitted explicit `map:` attributes, causing Prisma to expect default `<table>_<column>_fkey` and `<table>_pkey` names instead.

**Developer's challenge**

Because both `workout_exercise_id` and `workout_session_id` are `NOT NULL`, PostgreSQL always enforces the composite foreign key `fk_set_exercise_session` (under default `MATCH SIMPLE` semantics), guaranteeing both existence and same-session ownership. Adding a separate single-column FK on `workout_exercise_id` is redundant, and leaving constraint names unmapped creates a silent mismatch between the Prisma datamodel and the deployed SQL schema.

**Potential issues if kept as originally generated**

1. **False schema drift and risky future migrations:** Running `prisma migrate diff` or `prisma migrate dev` treats the unmapped FKs, PKs, and extra FK as drift and can generate spurious `DROP CONSTRAINT` / `ADD CONSTRAINT` statements. On larger tables (such as `workout_sets`), re-adding foreign keys triggers extra locks and full-table validation scans.
2. **Unnecessary write overhead:** Every bulk insert or update into `workout_sets` would execute an extra referential integrity check for `fk_workout_sets_workout_exercise_id` without adding any data integrity guarantee beyond `fk_set_exercise_session`.
3. **Inconsistent diagnostics and maintenance friction:** Database errors and constraint logs would expose different constraint names than what the Prisma schema implies, increasing the chance of misreading migration diffs or writing inaccurate constraint-error mappings.

**Final decision & update (how it was fixed and prevented)**

1. **Removed the redundant FK:** Deleted `fk_workout_sets_workout_exercise_id` from `migration.sql`, leaving `fk_set_exercise_session` (composite FK, `ON DELETE RESTRICT ON UPDATE RESTRICT`) as the authoritative relationship from `workout_sets` to `workout_exercises` (14 verified `RESTRICT` foreign keys total in PostgreSQL).
2. **Aligned constraint naming explicitly:** Added explicit `map: "fk_..."` attributes on the 8 unmapped single-column foreign keys (`exercise_muscle_groups`, `workout_exercises`, `personal_records`, `personal_record_history`, `idempotency_keys`, and `workout_anomalies`) and explicit `map: "pk_<table>"` attributes on all 10 primary keys in `prisma/schema.prisma` to match `migration.sql`.
3. **Added cross-check and deployment safeguards:** Cross-checked `prisma/schema.prisma` against `migration.sql` using `prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script`, verified actual `pg_constraint` definitions and `confdeltype = 'r'` directly inside PostgreSQL 16 after applying the migration, and standardized on `prisma migrate deploy` (rather than `prisma migrate dev`) so SQL-only `CHECK` constraints, partial indexes, and `pg_trgm` GIN indexes are preserved.

**Impact**

Eliminated redundant FK validation on `workout_sets` writes, kept Prisma metadata aligned with PostgreSQL constraint names, and reduced the risk of noisy drift or unintended constraint churn in future migrations.

## 3. Prompting Strategy

An iterative, context-driven prompting strategy was used instead of asking AI to generate the entire application in one request.

The workflow was:

1. Provide the assignment requirements and relevant business context.
2. Break the work into phases, starting with requirement analysis and system design.
3. Ask AI to propose designs and explain technical trade-offs.
4. Challenge assumptions and request revisions when business or technical issues were identified.
5. Approve the design before implementation.
6. Give Cursor focused implementation tasks with explicit requirements and acceptance criteria.
7. Review generated code, run tests, and request targeted fixes.
8. Commit changes incrementally with meaningful messages.

Project-level AI rules and architecture decisions should be maintained as shared context so AI tools can follow the approved design consistently.

## 4. Human Review and Responsibility

AI assistance does not replace engineering ownership.

The developer is responsible for:

- Validating business requirements.
- Reviewing architectural decisions.
- Identifying incorrect or incomplete AI suggestions.
- Understanding generated code.
- Reviewing database constraints, migration parity, and transaction boundaries.
- Running tests and verifying actual behavior.
- Accepting or rejecting implementation changes.

AI-generated code is not considered complete until it has passed code review and the relevant tests.

## 5. Development and Git History

Development is organized into incremental phases:

- Project foundation.
- Database and domain implementation.
- Workout logging.
- Workout history.
- Personal Records.
- Testing and performance verification.
- Documentation and final review.

Git commits should represent actual implementation and refinement steps, with meaningful messages. No artificial commits should be created to misrepresent the development process.

## 6. Key Takeaway

The main value of AI in this project is not simply generating code faster.

AI helps explore implementation options, identify edge cases, and accelerate development. Engineering judgment is required to evaluate its suggestions against business requirements, data integrity, performance, and future extensibility.

The final architecture reflects reviewed and deliberate engineering decisions rather than blindly accepting AI-generated output.