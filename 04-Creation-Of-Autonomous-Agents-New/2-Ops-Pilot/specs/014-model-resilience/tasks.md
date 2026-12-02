# Tasks: Model Resilience

**Input**: Design documents from `specs/014-model-resilience/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/chat.md`

**Tests**: Deterministic tests are required by FR-009. Use injected model runnables and failures; no live provider calls.

**Organization**: Tasks are grouped by user story so each increment can be implemented and verified independently.

## Phase 1: Setup

**Purpose**: Clarify the existing optional reserve-model configuration without changing dependencies.

- [x] T001 Document `OPENROUTER_MODEL_FALLBACK` as optional and sharing `OPENROUTER_API_KEY` in `.env.example`, preserving the existing example model identifier.

---

## Phase 2: Foundational

**Purpose**: Add the shared schemas needed by the model factory, strategies, and HTTP response.

- [x] T002 Add schema tests in `src/agents/trace.test.ts` and `src/services/chat-service.test.ts` for a fallback event with non-empty `node`, `primaryModel`, and `fallbackModel`, literal `type: "fallback"` and `failureCategory: "primary_exhausted"`, its safe formatter output, and a successful chat response requiring non-empty `metrics.modelUsed`.
- [x] T003 Implement the fallback event and formatter in `src/agents/types.ts` and `src/agents/trace.ts`, and the response metric in `src/services/chat-service.ts`; keep strategy-level `modelUsed` optional, require it on `ChatResponse`, and reject extra/raw provider-error fields.

**Checkpoint**: Shared response and trace schemas are ready before story implementation.

---

## Phase 3: User Story 1 - Continue Requests with a Reserve Model (Priority: P1) 🎯 MVP

**Goal**: Retry the primary within a bounded limit, use an optional reserve once, and return a successful answer with the configured final-answer model identified.

**Independent Test**: With injected model branches, verify primary success, primary recovery on retry, reserve success after primary exhaustion, and primary-only behavior when no reserve is configured. Check the returned answer and `metrics.modelUsed` without network access.

### Tests for User Story 1

- [x] T004 [P] [US1] Add model-factory tests in `src/agents/model.test.ts` for primary success, transient retry recovery, three total primary attempts, reserve success after exhaustion, one reserve attempt, absent reserve, and non-transient errors bypassing retry/fallback.
- [x] T005 [P] [US1] Add strategy tests in `src/agents/strategies.test.ts` proving `metrics.modelUsed` identifies the model that generated the final answer, including when a later critic/model call uses a different branch.
- [x] T006 [P] [US1] Add production-graph tests in `src/agents/production-graph.test.ts` for successful fallback trace attribution and final `metrics.modelUsed` in the `ChatResponse`.

### Implementation for User Story 1

- [x] T007 [US1] Extend `src/agents/model.ts` to validate required non-empty `OPENROUTER_MODEL` and `OPENROUTER_API_KEY`, accept optional non-empty `OPENROUTER_MODEL_FALLBACK`, compose the primary with `.withRetry({ stopAfterAttempt: 3 })` before `.withFallbacks([reserve])`, use a typed adapter so only transient failures reach that chain, and preserve plain and structured-output callers.
- [x] T008 [US1] Propagate the actual answer-producing model through ReAct, plan-and-execute, and reflection results in `src/agents/react.ts`, `src/agents/plan-and-execute.ts`, and `src/agents/reflection.ts`.
- [x] T009 [US1] Aggregate context/router fallback events and the strategy's final-answer model into the response in `src/agents/production-graph.ts` and `src/services/conversation-summarizer.ts`, without counting summary/router models as `metrics.modelUsed`.

**Checkpoint**: A successful chat uses the primary or reserve as appropriate, includes the correct answer and `metrics.modelUsed`, and contains no fallback event when the primary succeeds.

---

## Phase 4: User Story 2 - Receive a Clear Service-Unavailable Result (Priority: P1)

**Goal**: Return a stable sanitized 503 when all configured model branches fail, without changing validation, timeout, conversation, or tool-error handling.

**Independent Test**: Inject primary exhaustion with and without a reserve; verify `/chat` returns 503, includes only sanitized fallback diagnostics, and has no answer or metrics. Verify unrelated errors retain their existing statuses.

### Tests for User Story 2

- [x] T010 [US2] Add HTTP tests in `src/http/server.test.ts` for 503 after total model failure with and without a reserve, absence of `answer`/`metrics`/`modelUsed`, secret-free diagnostics, and unchanged handling of invalid requests and operational-tool failures.

### Implementation for User Story 2

- [x] T011 [US2] Add `ModelUnavailableError` carrying only sanitized fallback events in `src/agents/model.ts` and map only that error to `{ error: "Models unavailable", trace }` with status 503 in `src/http/server.ts`; preserve all existing non-model error mappings.

**Checkpoint**: Total model exhaustion is distinguishable from invalid requests, timeouts, unknown conversations, and operational-tool failures.

---

## Phase 5: User Story 3 - Inspect Model Failover (Priority: P2)

**Goal**: Record every reserve activation in the response path with its originating graph node, preserve request isolation, and keep detached-learning diagnostics out of the assembled chat response.

**Independent Test**: Simulate multiple model calls with multiple reserve activations and concurrent requests. Verify one trace event per activation, correct node/model transitions, no cross-request telemetry, and `metrics.modelUsed` for the final-answer invocation.

### Tests for User Story 3

- [x] T012 [P] [US3] Extend multi-call and concurrency coverage in `src/agents/production-graph.test.ts` to assert every fallback transition is traced at its originating node and the answer model is reported even when later calls use another model.
- [x] T013 [P] [US3] Add tests in `src/memory/learning-reflector.test.ts` proving reserve diagnostics are delivered out-of-band while learning remains asynchronous and non-fatal and does not alter the chat trace.

### Implementation for User Story 3

- [x] T014 [P] [US3] Use invocation-local telemetry across `src/agents/model.ts`, `src/agents/production-graph.ts`, `src/agents/react.ts`, `src/agents/plan-and-execute.ts`, `src/agents/reflection.ts`, and `src/services/conversation-summarizer.ts` to record every reserve activation exactly once with the actual graph node and avoid shared mutable request state.
- [x] T015 [P] [US3] Add a sanitized out-of-band fallback diagnostic callback to `src/memory/learning-reflector.ts` and wire it through `src/http/server.ts` without awaiting learning or adding its event to the returned `ChatResponse`.

**Checkpoint**: Multi-model requests expose every response-path transition while model identity remains tied to the final answer; detached learning remains isolated from the response.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Keep the public contract and validation guide aligned with the implementation.

- [x] T016 Update `specs/014-model-resilience/contracts/chat.md` and `specs/014-model-resilience/quickstart.md` to match the final response schemas, environment names, and deterministic scenarios.
- [x] T017 Run `npm test` and `npm run typecheck` from `package.json`; resolve any regressions in the touched source and test files.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: T001 documents the existing environment convention.
- **Foundational (Phase 2)**: T002 must pass before T003; Phase 2 blocks all user-story work.
- **User Story 1 (Phase 3)**: Depends on the shared schemas. T004, T005, and T006 are independent test tasks; T007 follows T004, T008 follows T007 and T005, and T009 follows T007, T008, and T006.
- **User Story 2 (Phase 4)**: Depends on User Story 1's model-exhaustion signal. T010 precedes T011.
- **User Story 3 (Phase 5)**: Depends on User Story 1's invocation telemetry. T012 and T013 can proceed in parallel; T014 follows T012, and T015 follows T013. It does not depend on User Story 2's HTTP mapping.
- **Polish (Phase 6)**: T016 and T017 run after the desired stories; run validation after the documentation is aligned.

### User Story Dependencies

- **User Story 1 (P1)**: Starts after the foundational schemas; independently delivers successful primary and reserve responses.
- **User Story 2 (P1)**: Builds on the model-exhaustion signal from User Story 1 to expose the HTTP 503 contract.
- **User Story 3 (P2)**: Builds on User Story 1's model identity and trace propagation; independent of User Story 2's status mapping.

### Parallel Opportunities

- In User Story 1, T004, T005, and T006 target separate test files and can be written in parallel after Phase 2.
- In User Story 3, T012 and T013 target separate test files; after they pass, T014 and T015 can be implemented in parallel because they touch separate runtime paths.
- User Stories 2 and 3 can proceed independently after User Story 1 if implementation capacity allows, while preserving the listed task dependencies.

## Parallel Examples

### User Story 1

```text
Task T004: Add retry/fallback factory tests in src/agents/model.test.ts
Task T005: Add final-model strategy tests in src/agents/strategies.test.ts
Task T006: Add response integration tests in src/agents/production-graph.test.ts
```

### User Story 2

```text
Task T010: Add sanitized 503 and unchanged-error tests in src/http/server.test.ts
```

### User Story 3

```text
Task T012: Add multi-call/concurrency tests in src/agents/production-graph.test.ts
Task T013: Add out-of-band learning tests in src/memory/learning-reflector.test.ts
```

## Implementation Strategy

### MVP First (User Story 1)

1. Complete Setup and Foundational tasks.
2. Complete User Story 1 and run its deterministic tests.
3. Verify primary success, retry recovery, reserve success, and `metrics.modelUsed`.
4. Continue with User Story 2 before exposing the feature in an HTTP deployment.

### Incremental Delivery

1. Complete User Story 1 for resilient successful responses.
2. Add User Story 2 so exhausted model availability returns the stable 503 contract.
3. Add User Story 3 for all-transition tracing, concurrency isolation, and out-of-band learning diagnostics.
4. Run `npm test` and `npm run typecheck` after all desired stories.

## Notes

- Every task uses the required checkbox, sequential ID, optional `[P]`, story label for story phases, and concrete file path.
- Tests are required by FR-009 and are listed before their corresponding implementation tasks.
- Do not add credentials to `.env.example`, tests, traces, or HTTP errors.
