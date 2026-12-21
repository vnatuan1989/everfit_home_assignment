# Everfit Workout Logging API — Architecture Decision Log (ADR)

**Document:** Architecture & Design Decision Log  
**Version:** 1.0  
**Status:** Active (Phase 0 Baseline)  
**Last Updated:** 2026-12-21  

---

| ID | Decision Area | Approved Decision | Rationale & Trade-offs |
|---|---|---|---|
| **ADR-01** | **Architecture Style** | Modular Monolith (NestJS + TypeScript) | Strong ACID transactions across Workout Logging, Idempotency, and PR updates without microservice distributed-transaction overhead. Clear module boundaries allow future extraction if needed. |
| **ADR-02** | **Database Engine** | PostgreSQL + Prisma ORM (with custom SQL migrations) | Exact `NUMERIC` arithmetic, composite FKs, partial B-Tree indexes, `pg_trgm` GIN indexes, and atomic conditional `UPSERT`s. Outperforms MongoDB for relational integrity and complex PR recalculations. |
| **ADR-03** | **No `users` Table** | Omit `users` table; store `user_id` (`UUID`) as external identifier | Authentication and user management are explicitly out of scope. Keeps schema focused while remaining easy to link to an external auth/user service later. |
| **ADR-04** | **Controlled Exercise Catalog** | Enforce `exercise_id` FK to active `exercises`; reject arbitrary free-text names | Prevents fragmented workout data (`"Bench Press"` vs. `"bench"`), guarantees accurate PR aggregation, and enables database-driven muscle-group mapping. |
| **ADR-05** | **Historical Snapshots** | Store `exercise_name_snapshot` and `exercise_type_snapshot` in `workout_exercises` | Preserves historical display names if catalog metadata changes later, while PRs still aggregate reliably by immutable `exercise_id`. |
| **ADR-06** | **Repeatable Exercises in Session** | Allow same `exercise_id` multiple times per session via `UNIQUE (workout_session_id, position)` | Matches real-world training (supersets, revisiting an exercise). `MAX_SESSION_REPS` sums reps across all occurrences of that exercise within the session. |
| **ADR-07** | **Immutable `exercise_type`** | Forbid changing `exercise_type` (`WEIGHTED` $\leftrightarrow$ `BODYWEIGHT`) once referenced | Prevents corrupting historical PR metrics. To change type, deactivate the old exercise (`is_active = false`) and create a new one. |
| **ADR-08** | **Dual Weight Storage & Extensible Units** | Store `original_weight`, `original_unit` (`VARCHAR`, no DB enum), and `weight_kg NUMERIC(12,4)` | Meets spec requirement to keep original values alongside normalized `kg`. Avoiding DB enums allows adding new units (e.g., `stone`) via `UnitConversionRegistry` (Strategy Pattern) with zero DB migrations. |
| **ADR-09** | **Denormalized `workout_session_id` in `workout_sets`** | Include `workout_session_id` in `workout_sets` with composite FKs | Enforces session consistency at the PostgreSQL layer (`set -> exercise -> session` and `PR -> (set, session)`) and speeds up batch-loading sets for paginated history. |
| **ADR-10** | **Dedicated PR Tables** | Maintain `personal_records` (current snapshot) + `personal_record_history` (append-only) | Provides $O(1)$ indexed PR reads at 50K+ records/user, preserves PR progression milestones, and supports auditable invalidation on soft delete. |
| **ADR-11** | **Period-Best Time-Range Comparison** | Compare best performance achieved within `periodA` vs. `periodB` (Period-Best) | Gives coaches actionable visibility into both progress and regressions across time windows (e.g., this month vs. last month), rather than returning `null` when an all-time PR was not broken. |
| **ADR-12** | **Soft Delete & PR Rebuild** | Soft-delete `workout_sessions` (`deleted_at`); enforce `ON DELETE RESTRICT` on all FKs | Preserves audit trail and prevents orphaned references. Soft-deleting a session transactionally invalidates its `personal_record_history` and recomputes affected `personal_records` snapshots. |
| **ADR-13** | **Atomic Idempotency & Concurrency** | Dedicated `idempotency_keys` table + single-transaction commit + sorted atomic PR `UPSERT` | Eliminates `SELECT`-then-`INSERT` race conditions and dangling `PROCESSING` keys; deterministic lock ordering prevents deadlocks under concurrent writes. |
| **ADR-14** | **Partial-Match Indexing** | Include `pg_trgm` GIN indexes on `exercises.name` and `workout_exercises.exercise_name_snapshot` in v1.0 | Partial-match exercise filtering is a core requirement that must stay fast at $\ge 50{,}000$ entries/user. Verified via `EXPLAIN ANALYZE` in Phase 6. |