---
description: "Implementation tasks for persisted request traces and JSON logs"
---

# Tasks: Persisted Trace and JSON Logs

**Input**: Design documents from `specs/015-persisted-trace-logs/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: Tests are included because FR-013 explicitly requires deterministic coverage for request-ID consistency, durable retrieval, ordering, unknown requests, JSON logging, and secret redaction.

**Organization**: Tasks are grouped by the three user stories in `spec.md`. The trace retrieval implementation is shared with User Story 1; User Story 3 adds independent durability and edge-case regression coverage rather than duplicating the endpoint.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel with other tasks whose dependencies are complete; uses different files.
- **[Story]**: User-story label (`US1`, `US2`, or `US3`); omitted for setup, foundation, and polish tasks.
- Every task includes the file path it creates or changes.

## Phase 1: Setup

**Purpose**: Confirm project scaffolding and dependencies.

No setup tasks are needed: the TypeScript service, Express, Zod, `node:sqlite`, and `node:test`/`tsx` are already configured. Do not add dependencies for this feature.

---

## Phase 2: Foundational

**Purpose**: Define the shared persistence contract required by the HTTP and SQLite implementations.

- [X] T001 Define Zod request and trace record schemas plus the `RequestStore` interface in `src/store/request-store.ts`. Include the exact statuses `in_progress`, `ok`, `error`, and `timeout`; request fields `id`, nullable `userId`, `route`, `modelUsed`, `promptTokens`, `latencyMs`, `metrics`, and `failureCategory`; ISO 8601 `startedAt` and nullable `completedAt`; non-negative zero-based trace `seq`; and the existing trace event types `thought`, `plan`, `critique`, `answer`, `action`, `observation`, `summarize`, `fallback`, and `route`.

**Checkpoint**: The request-store contract is defined; user-story test and implementation work can begin.

---

## Phase 3: User Story 1 - Correlate and inspect a chat request (Priority: P1) 🎯 MVP

**Goal**: Give each `/chat` request one ID in its response body and header, persist its outcome and metrics, and retrieve its sanitized trace in event order.

**Independent Test**: Use a deterministic fake strategy to submit a successful chat request, compare the body `requestId` with `X-Request-Id`, and retrieve the persisted request, metrics, and trace. Repeat with a failed request and verify it is not represented as a successful answer.

### Tests for User Story 1

> Write these tests first and verify that they fail before implementing the corresponding behavior.

- [X] T002 [P] [US1] Add `node:test` cases in `src/store/sqlite-request-store.test.ts` proving that a new request has status `in_progress` with `completedAt`, `httpStatus`, and metrics null; successful finalization stores `userId`, `route`, `modelUsed`, nullable `promptTokens`, `latencyMs`, full metrics, and status `ok`; and failed requests are not marked `ok` or given fabricated metrics.
- [X] T003 [P] [US1] Add `node:test` cases in `src/obs/trace-redaction.test.ts` for nested secret-bearing fields and recognizable credential values, asserting that unrelated structured trace values remain intact.
- [X] T004 [P] [US1] Extend `src/http/server.test.ts` with deterministic tests for identical `requestId` values in successful and error `/chat` bodies and response headers, plus retrieval of the request record and trace through `GET /requests/:id`.

### Implementation for User Story 1

- [X] T005 [US1] Implement the pure recursive trace-redaction helper in `src/obs/trace-redaction.ts`; redact known secret fields and recognizable credential patterns while preserving the existing trace-event structure.
- [X] T006 [US1] Implement `SqliteRequestStore` in `src/store/sqlite-request-store.ts` using `DatabaseSync`, prepared statements, Zod-validated rows, and atomic request finalization. Create `requests` with `id`, `user_id`, `route`, `model_used`, `prompt_tokens`, `latency_ms`, status, timestamps, HTTP status, full metrics JSON, and sanitized failure category; constrain status to `in_progress`, `ok`, `error`, or `timeout`. Create `trace_events` with zero-based non-negative `seq`, `node`, `type`, full redacted event `payload_json`, and `occurred_at`; use `(request_id, seq)` as the key and reference `requests(id)`; retrieve events ordered by `seq`; support the configured database path and `:memory:`.
- [X] T007 [US1] Add request-ID middleware before `express.json()`, include the ID in every `/chat` response body and the `X-Request-Id` header, persist success and error outcomes, expose `GET /requests/:id`, and inject/close the production request store in `src/http/server.ts`; update the `createApp` test setup in `src/http/server.test.ts` to use an isolated in-memory request store.

**Checkpoint**: User Story 1 works independently with deterministic strategies and in-memory persistence.

---

## Phase 4: User Story 2 - Review request activity safely (Priority: P2)

**Goal**: Emit one-line JSON records for observability events using metadata only.

**Independent Test**: Capture log output for a request lifecycle and its trace events; parse each line as one JSON object and verify that request content, trace payloads, credentials, and raw errors are absent.

### Tests for User Story 2

> Write these tests first and verify that they fail before implementing the corresponding behavior.

- [X] T008 [P] [US2] Add `node:test` cases in `src/obs/logger.test.ts` proving that each event emits one JSON object on one line, accepts only the metadata fields from `data-model.md`, and rejects payload or raw-error fields.

### Implementation for User Story 2

- [X] T009 [US2] Implement the strict metadata-only event logger in `src/obs/logger.ts`; serialize one record per line with timestamp, level, request ID, node, `type`, route, and real `tokens` metadata when available, without accepting or serializing payloads.
- [X] T010 [US2] Extend `src/http/server.test.ts` with a captured-writer integration test for request lifecycle and trace-event logs; assert that trace node and type appear while request text, trace payloads, credentials, and provider error details do not.
- [X] T011 [US2] Integrate the logger into request lifecycle and trace-event handling in `src/http/server.ts`; emit metadata for each trace event and the successful completion event `{ requestId, node: "resposta", type: "done", route, tokens: promptTokens }` without changing existing HTTP status behavior.

**Checkpoint**: User Story 2 produces parseable metadata-only JSON logs independently of model-provider access.

---

## Phase 5: User Story 3 - Retrieve trace data consistently (Priority: P2)

**Goal**: Prove that persisted trace payloads survive restarts, preserve insertion order when timestamps tie, and are not exposed for unknown or incomplete requests.

**Independent Test**: Persist multiple events with identical timestamps, close and reopen a file-backed store, and verify request metrics, redacted payloads, and original event order. Verify unknown IDs return 404 and in-progress records are not presented as success.

### Regression Tests for User Story 3

> The persistence and retrieval implementation is shared with User Story 1; these tests exercise the additional durability and edge-case acceptance criteria.

- [X] T012 [P] [US3] Add a file-backed close/reopen test in `src/store/sqlite-request-store.test.ts` that stores metrics and multiple sanitized events, uses a test-only prepared `UPDATE` against the temporary database to set identical `occurred_at` values, then reopens the store and verifies the request, payloads, and sequence order survive.
- [X] T013 [US3] Add HTTP regression tests in `src/http/server.test.ts` proving that an unknown `GET /requests/:id` returns a generic 404 without another request's data and that an `in_progress` request has null completion/status/metrics and is not reported as successful.

**Checkpoint**: User Story 3's restart, ordering, redaction, and unknown-request criteria pass independently of live model services.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Validate the complete feature and keep the runnable guide aligned with the implementation.

- [X] T014 Run the focused acceptance command documented in `specs/015-persisted-trace-logs/quickstart.md`; resolve failures in the source/test files named by that command and keep the guide's runnable command and expected results accurate.
- [X] T015 Run `npm run typecheck` and `npm test` from the project root as defined in `package.json`; resolve any regressions in the touched source and test files.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No tasks; the existing project scaffold and dependencies are sufficient.
- **Foundational (Phase 2)**: T001 defines the interface and schemas; it blocks all feature tasks.
- **User Story 1 (Phase 3)**: Depends on T001; provides the MVP request store, `/chat` correlation, and retrieval implementation.
- **User Story 2 (Phase 4)**: T008-T009 can run after T001 and in parallel with User Story 1 work. T010-T011 depend on the User Story 1 HTTP integration in T007.
- **User Story 3 (Phase 5)**: Depends on the shared store and HTTP implementation in T006-T007. T013 follows T011 because both change `src/http/server.test.ts`.
- **Polish (Phase 6)**: Depends on all desired user-story work.

### User Story Dependencies

- **User Story 1 (P1)**: Starts after T001; no dependency on another user story.
- **User Story 2 (P2)**: Logger unit work can start after T001; HTTP integration depends on User Story 1's controller and store wiring.
- **User Story 3 (P2)**: Uses the User Story 1 persistence/retrieval implementation and adds restart and edge-case regression coverage. It does not require the logger story.

### Within Each User Story

- Tests are written before their corresponding implementation and should fail before implementation begins.
- Store interfaces and schemas precede persistence.
- Trace redaction precedes persistence of trace payloads.
- The store precedes HTTP composition and endpoint wiring.
- The logger unit test precedes logger implementation; HTTP logging integration follows the User Story 1 controller changes.

### Parallel Opportunities

- T002, T003, and T004 edit separate test files and can run in parallel after T001.
- T008-T009 can proceed in parallel with User Story 1 implementation because they edit `src/obs/logger.*`; route integration T010-T011 waits for T007.
- T012 can run alongside the User Story 2 logger work after T006-T007 because it changes the SQLite store test file.
- T005 and T006 are sequential because persistence depends on redaction; T007 waits for T004 and T006.

## Parallel Example: User Story 1

```text
After T001, run these test-writing tasks concurrently:
T002: Add SQLite request-store lifecycle tests in src/store/sqlite-request-store.test.ts
T003: Add trace-redaction tests in src/obs/trace-redaction.test.ts
T004: Add request-ID and retrieval HTTP tests in src/http/server.test.ts

Then implement in dependency order:
T005: Implement src/obs/trace-redaction.ts
T006: Implement src/store/sqlite-request-store.ts
T007: Integrate the store and HTTP behavior in src/http/server.ts
```

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete T001.
2. Complete User Story 1, including its tests, redaction helper, SQLite store, and HTTP endpoints.
3. Stop and validate the body/header ID match, durable request and trace lookup, and accurate failure outcomes.
4. Deliver the MVP without requiring real model-provider credentials.

### Incremental Delivery

1. Complete the User Story 1 MVP and validate it with deterministic strategies.
2. Add User Story 2's metadata-only event logger and HTTP integration.
3. Add User Story 3's file-backed restart, equal-timestamp ordering, and not-found/in-progress regression cases.
4. Run the focused quickstart and then the full typecheck and test suite.

## Notes

- `[P]` means the task can run concurrently with other tasks once its listed dependencies are complete and does not edit the same file.
- Every story task is labeled `[US1]`, `[US2]`, or `[US3]`; setup, foundational, and polish tasks have no story label.
- No dependencies or tooling are added for this feature.
