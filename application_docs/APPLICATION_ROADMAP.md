# Everfit Workout Logging API — Application Roadmap

**Document:** Application Roadmap  
**Version:** 1.0  
**Status:** Draft — pending user approval  
**Last Updated:** 2026-12-21

## 1. Project Goal

Build a production-minded Workout Logging API for the Everfit Back End Engineer assignment.

The application will support:
- Controlled exercise catalog.
- Workout sessions containing multiple exercises and sets.
- Bulk workout logging with atomic transaction behavior.
- Workout history, filtering, and cursor pagination.
- Personal Record (PR) tracking and time-range comparison.
- Input validation, idempotency, abuse protection, and basic anomaly flagging.
- Automated tests, performance validation, and technical documentation.

## 2. Agreed Technical Direction

| Area | Decision |
|---|---|
| Architecture | Modular Monolith |
| Backend | Node.js + NestJS + TypeScript |
| Database | PostgreSQL |
| ORM | Prisma |
| Validation | class-validator / class-transformer |
| API documentation | Swagger / OpenAPI |
| Testing | Jest + Supertest |
| Local environment | Docker Compose |
| Logging | Structured logging (Pino or equivalent) |
| Authentication | Out of scope; `userId` is supplied as an API parameter |
| Exercise input | Controlled catalog; arbitrary client-created exercise names are out of scope |
| Workout write | One session may contain multiple exercises and sets; bulk request is atomic |
| PR persistence | Current PR snapshot plus append-only achievement history |
| Deletion | Soft delete workout sessions; preserve historical records and audit trace |

## 3. Delivery Phases

### Phase 0 — Requirements & Technical Design

**Objective:** Finalize the business rules and technical design before implementation.

**Work items**
- Confirm assignment scope and non-functional requirements.
- Finalize domain terminology and business rules.
- Design ERD and data dictionary.
- Define API contracts and error response conventions.
- Define indexes and query strategy.
- Define transaction, idempotency, concurrency, and deletion behavior.
- Define validation, abuse protection, and anomaly-flagging policy.
- Record AI suggestions, human challenges, decisions, and rationale.

**Deliverables**
- `application_docs/01_REQUIREMENTS/REQUIREMENTS.md`
- `application_docs/02_SYSTEM_DESIGN/SDD.md`
- `application_docs/03_DATABASE_DESIGN/ERD.md`
- `application_docs/03_DATABASE_DESIGN/DATA_DICTIONARY.md`
- `application_docs/03_DATABASE_DESIGN/INDEX_STRATEGY.md`
- `application_docs/04_API_DESIGN/API_SPECIFICATION.md`
- Updated `ai_docs/AI_WORKFLOW.md` and `ai_docs/DECISION_LOG.md`

**Exit criteria**
- User approves the ERD, business rules, and API contracts.
- No unresolved design decision blocks implementation.

### Phase 1 — Project Foundation

**Objective:** Establish a runnable, maintainable NestJS project.

**Work items**
- Initialize NestJS + TypeScript project.
- Configure environment variables and configuration validation.
- Configure PostgreSQL and Docker Compose.
- Integrate Prisma.
- Add structured logging.
- Add global exception handling and response conventions.
- Add health-check endpoint.
- Configure linting, formatting, and test scripts.

**Deliverables**
- Runnable application locally and through Docker Compose.
- Initial project structure and configuration.
- Health-check and foundation tests.
- README setup instructions.

**Exit criteria**
- A clean checkout can be started using documented commands.
- Automated foundation tests pass.

### Phase 2 — Database & Domain Foundation

**Objective:** Implement the approved data model and shared domain utilities.

**Work items**
- Implement Prisma schema and migrations.
- Create controlled exercise catalog and muscle-group mappings.
- Add seed data for representative exercises and muscle groups.
- Implement unit conversion and normalized kilogram storage.
- Implement date/time normalization and UTC handling.
- Implement shared domain types and PR metric definitions.

**Deliverables**
- Database migrations and seed scripts.
- Catalog and domain modules.
- Unit tests for conversion and domain utilities.

**Exit criteria**
- Database schema matches the approved ERD.
- Seed and migration commands work reliably.
- Domain utility tests pass.

### Phase 3 — Workout Logging

**Objective:** Create workout sessions and their exercise/set records safely.

**Work items**
- Implement request DTOs and validation.
- Implement controlled exercise lookup.
- Implement bulk workout-session creation.
- Normalize supported weight units to kilograms.
- Persist session, exercise, and set records in one transaction.
- Implement idempotency key handling, including payload mismatch and concurrent retry behavior.
- Apply request-size and collection-size limits.

**Deliverables**
- Workout logging API endpoints.
- Integration tests for success and validation failures.
- Transaction rollback tests.
- Idempotency and concurrent-request tests.

**Exit criteria**
- Valid bulk requests create complete sessions.
- Invalid requests do not leave partial data.
- Repeated idempotent requests do not create duplicate sessions.

### Phase 4 — Workout History

**Objective:** Provide scalable workout history retrieval and filtering.

**Work items**
- Implement history query endpoint.
- Support date range, exercise, and muscle-group filters where applicable.
- Support requested-unit conversion in responses.
- Implement deterministic cursor pagination.
- Apply soft-delete visibility rules.
- Validate query plans and indexes.

**Deliverables**
- Workout history API.
- Integration tests for filters, pagination, and deleted records.
- Query/index verification notes.

**Exit criteria**
- Filters return correct results.
- Cursor pagination has stable ordering and no duplicate/missing rows under normal pagination.
- Queries use appropriate indexes on representative data.

### Phase 5 — Personal Records (PR) Engine

**Objective:** Maintain current PR snapshots and PR achievement history.

**Work items**
- Implement weighted exercise metrics:
  - Maximum weight.
  - Maximum single-set volume (`reps × weight_kg`).
  - Estimated 1RM using Epley formula.
- Implement bodyweight exercise metrics:
  - Maximum reps in one set.
  - Maximum total reps for an exercise within one session.
- Persist current PR snapshots.
- Append history only when a new PR achievement occurs.
- Implement time-range comparisons.
- Recompute affected PRs when a source workout session is soft-deleted.
- Define deterministic tie-breaking and invalidation behavior.

**Deliverables**
- PR endpoints and domain services.
- Unit and integration tests for metric calculations.
- Tests for ties, time ranges, and deletion/recalculation.

**Exit criteria**
- PR values and achievement dates match the approved rules.
- Snapshot and history remain consistent after writes and soft deletes.

### Phase 6 — Security, Reliability & Performance Validation

**Objective:** Validate resilience and behavior under realistic and abusive workloads.

**Work items**
- Verify rate limiting strategy.
- Verify request body and collection-size limits.
- Add basic anomaly detection/flagging for suspicious workout patterns.
- Verify idempotency and transaction behavior under concurrency.
- Generate representative dataset of at least 50,000 workout records per test user where practical.
- Run load tests and inspect PostgreSQL query plans with `EXPLAIN ANALYZE`.
- Tune indexes and queries based on measurements.
- Review logging and sensitive-data handling.

**Deliverables**
- Security/reliability test cases.
- Performance test scripts and results.
- Query-plan evidence and optimization notes.
- Updated technical decisions where measurements justify changes.

**Exit criteria**
- No known correctness issue under tested concurrent writes.
- Performance bottlenecks are measured and documented.
- Suspicious patterns are flagged according to the agreed policy without indiscriminately blocking legitimate users.

### Phase 7 — Documentation & Final Acceptance

**Objective:** Prepare the repository and evidence for assignment submission.

**Work items**
- Complete README with architecture, setup, environment, migrations, seed, and API usage.
- Complete system design and database documentation.
- Complete API specification and representative examples.
- Complete AI workflow and critical evaluation records.
- Review Git history for meaningful incremental commits.
- Run full automated test suite from a clean environment.
- Verify Docker-based startup and sample API flows.
- Perform final code review and known-limitations review.

**Deliverables**
- Complete GitHub repository.
- Final Markdown documentation.
- Test and performance evidence.
- AI adoption documentation.
- Final acceptance checklist.

**Exit criteria**
- Repository can be cloned and run using the README.
- Tests pass in the documented environment.
- Required assignment deliverables are present.
- User approves final submission.

## 4. Cross-Phase Working Agreement

Every phase follows this workflow:

1. Analyze.
2. Review and discuss.
3. Approve design.
4. Prepare focused Cursor implementation prompt.
5. Implement.
6. Review code.
7. Test.
8. Accept phase and update documentation.

Implementation must not begin for a phase until its design and acceptance criteria are sufficiently clear and approved.

## 5. Documentation Management

- `ai_docs/` stores AI workflow, critical evaluation, prompt strategy, and decision records.
- `application_docs/` stores approved application requirements and technical design.
- Markdown is the editable source of truth.
- PDF is the review/shareable publication output.
- A PDF marked Draft or Under Review must not be represented as an approved design.
- When implementation differs from design, record the discrepancy and update the relevant source document after review.

## 6. Scope Boundaries

The assignment focuses on workout logging, workout history, controlled exercise catalog, and personal records.

The following are not part of the initial implementation:
- Authentication and full authorization.
- Coach/client management.
- Workout-plan authoring and scheduling.
- AI/computer-vision exercise recognition.
- Video evidence verification.
- Full fraud-detection or machine-learning pipeline.
- Microservices deployment.

These may be documented as future extensions where relevant, but should not expand the initial implementation scope without an explicit decision.

## 7. Progress Tracker

Update the status and evidence as work proceeds.

| Phase | Status | Evidence / Notes |
|---|---|---|
| Phase 0 — Requirements & Technical Design | In progress | Requirements and architecture discussed; ERD design in progress |
| Phase 1 — Project Foundation | Not started | |
| Phase 2 — Database & Domain Foundation | Not started | |
| Phase 3 — Workout Logging | Not started | |
| Phase 4 — Workout History | Not started | |
| Phase 5 — Personal Records Engine | Not started | |
| Phase 6 — Security, Reliability & Performance | Not started | |
| Phase 7 — Documentation & Final Acceptance | Not started | |

---

**Important:** This roadmap is a planning baseline. Scope, deliverables, and exit criteria may be refined through explicit design discussions and recorded decisions. Do not mark a phase complete until its acceptance criteria have been reviewed.
