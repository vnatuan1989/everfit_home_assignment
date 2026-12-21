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
- Reviewing database constraints and transaction boundaries.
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
