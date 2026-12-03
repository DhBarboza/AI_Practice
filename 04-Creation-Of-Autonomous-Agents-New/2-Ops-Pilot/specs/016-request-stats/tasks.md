---
description: "Implementation tasks for request statistics"
---

# Tasks: Request Statistics

**Input**: Design documents from `specs/016-request-stats/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), [quickstart.md](./quickstart.md)

**Tests**: Tests are required by FR-014 and the project constitution; use deterministic records and `node:test` through `tsx`.

**Organization**: Tasks are grouped by user story so the top-level summary can be implemented and validated before the route/model breakdown.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel with tasks that touch different files and have no unfinished dependency.
- **[Story]**: User-story label (`US1` or `US2`); omitted for setup, foundation, and polish tasks.
- Every task names the file path it creates or changes.

## Phase 1: Setup

No setup tasks are needed; the project already uses Express, Zod, SQLite, and `node:test` through `tsx`.

## Phase 2: Foundational

**Purpose**: Define the request projection shared by the SQLite adapter and statistics service.

- [X] T001 Define a strict Zod `RequestStatsRecordSchema` for start time, nullable route/model/status/token/latency fields and add `listStartedBetween(from, to)` to the `RequestStore` interface in `src/store/request-store.ts`.

**Checkpoint**: The stats projection contract is available; story-specific tests and implementation can begin.

## Phase 3: User Story 1 - Review request statistics (Priority: P1) 🎯 MVP

**Goal**: Return validated time-window totals for requests, errors, real prompt tokens, known/unknown costs, and latency percentiles.

**Independent Test**: Seed a deterministic in-memory request store with records inside and outside the time window, call `GET /stats?since=24h`, and verify totals and the default/error behavior without invoking a model.

### Tests for User Story 1

> Write these tests first and verify they fail before implementing the corresponding behavior.

- [X] T002 [P] [US1] Add service tests in `src/services/request-stats-service.test.ts` for accepted/default/invalid duration windows, inclusive filtering boundaries, error classification, nullable prompt-token and latency values, `:free` cost zero, unknown cost, nearest-rank p50/p95, and empty samples.
- [X] T003 [P] [US1] Add SQLite tests in `src/store/sqlite-request-store.test.ts` proving `listStartedBetween(from, to)` returns only validated projection fields within inclusive start-time bounds and preserves null metrics.
- [X] T004 [P] [US1] Add deterministic HTTP tests in `src/http/server.test.ts` for the default and explicit `since` query, totals response, sanitized HTTP 400 for malformed/over-limit/unknown parameters, and an empty result.

### Implementation for User Story 1

- [X] T005 [US1] Implement the prepared, Zod-validated `listStartedBetween(from, to)` query and an idempotent `requests.started_at` index in `src/store/sqlite-request-store.ts`.
- [X] T006 [US1] Implement `since` parsing, time-window resolution, strict response schemas, and pure top-level summary calculations in `src/services/request-stats-service.ts`; count only `error`/`timeout`, sum available real `promptTokens`, compute nearest-rank latency percentiles, and report unknown costs as null.
- [X] T007 [US1] Add `GET /stats` to `src/http/server.ts`, validate query parameters and response output with Zod, query only the requested window, and return a sanitized 400 for invalid input.

**Checkpoint**: User Story 1 returns deterministic top-level stats from persisted records.

## Phase 4: User Story 2 - Compare routes and models (Priority: P2)

**Goal**: Include the same statistics separately by route and by model, including null groups.

**Independent Test**: Seed requests across multiple routes/models and verify each breakdown matches a separate calculation of its subset, including failures without route/model metadata.

### Tests for User Story 2

- [X] T008 [US2] Extend `src/services/request-stats-service.test.ts` with route/model grouping tests, null-key groups, deterministic group ordering, and per-group error/token/cost/percentile calculations.
- [X] T009 [US2] Extend `src/http/server.test.ts` with an HTTP contract test proving `byRoute` and `byModel` contain every group and do not expose request or trace payload data.

### Implementation for User Story 2

- [X] T010 [US2] Extend the validated response and pure aggregation in `src/services/request-stats-service.ts` to return sorted `byRoute` and `byModel` arrays, with null-valued keys retained and each group using the shared summary rules.

**Checkpoint**: Both breakdowns are consistent with the top-level aggregate and independently testable.

## Phase 5: Polish & Cross-Cutting Concerns

- [X] T011 Run the focused acceptance command documented in `specs/016-request-stats/quickstart.md` and keep its expected results accurate.
- [X] T012 Run `npm run typecheck` and `npm test` from the project root; resolve regressions in feature files.

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No tasks; project dependencies and test infrastructure already exist.
- **Foundational (Phase 2)**: T001 defines the projection contract required by all feature work.
- **User Story 1 (Phase 3)**: Depends on T001; delivers the MVP summary endpoint.
- **User Story 2 (Phase 4)**: Depends on the shared aggregation and endpoint from T006-T007.
- **Polish (Phase 5)**: Depends on both user stories.

### User Story Dependencies

- **User Story 1 (P1)**: Starts after T001; no dependency on another story.
- **User Story 2 (P2)**: Starts after the User Story 1 summary service exists; adds only route/model views of the same records.

### Parallel Opportunities

- T002, T003, and T004 edit separate test files and can be authored in parallel after T001.
- T005 and T006 can be implemented in parallel after the User Story 1 tests are established; they edit separate files.
- T008 and T009 can be authored in parallel after T007; they edit separate test files.

## Parallel Example: User Story 1

```text
After T001, author these tests concurrently:
T002: Add deterministic aggregation tests in src/services/request-stats-service.test.ts
T003: Add bounded SQLite projection tests in src/store/sqlite-request-store.test.ts
T004: Add GET /stats acceptance tests in src/http/server.test.ts

Then implement the request projection and aggregation, followed by HTTP wiring.
```

## Implementation Strategy

### MVP First

1. Complete T001.
2. Complete User Story 1, including tests, SQLite projection, pure aggregation, and HTTP route.
3. Validate totals, time bounds, error/token/cost rules, and percentiles without model-provider access.
4. Add User Story 2 breakdowns and validate them independently.
5. Run quickstart, typecheck, and the full project test suite.

## Notes

- `[P]` is reserved for tasks in different files with no dependency on unfinished work.
- The only cost known from current persisted data is zero for model IDs ending in `:free`; never invent a paid-model price.
- Request text and trace payloads are not part of the stats projection or response.
