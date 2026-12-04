# Tasks: OpsPilot War Room Web

**Input**: Design documents from `specs/017-war-room-web/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, and `contracts/`

**Tests**: Required by the project constitution and implementation plan. Use `node:test` through `tsx`; write focused tests before implementation and verify they fail for the missing behavior.

**Organization**: Tasks are grouped by the four P1 user stories in `spec.md`. Each story has an independent test criterion; integration dependencies are listed below.

## Phase 1: Setup

**Purpose**: Add the web workspace and runnable build/test/typecheck commands.

- [X] T001 Add the `web` npm workspace, React 19, React DOM, Vite 8, the React Vite plugin, and the CORS middleware/types in `package.json`, `web/package.json`, and `package-lock.json`; add `web:dev`, `web:build`, and root test/typecheck scripts that include both `src/` and `web/src/`.
- [X] T002 Create the Vite entry point and strict browser TypeScript configuration in `web/vite.config.ts`, `web/tsconfig.json`, `web/index.html`, and `web/src/main.tsx`; configure the public base as `/opspilot/`.

---

## Phase 2: Foundational

**Purpose**: Establish shared API contracts, cross-origin policy, and the accessible application shell before story work begins.

- [X] T003 [P] Add `node:test` coverage in `src/http/cors-config.test.ts` for exact-origin acceptance, rejection of wildcard/path/user-info/query/fragment origins, and allowed versus denied preflight requests.
- [X] T004 Implement startup validation and exact-origin CORS handling in `src/http/cors-config.ts` and `src/http/server.ts`; read `OPSPILOT_CORS_ORIGINS` as a comma-separated list of exact HTTP(S) origins, reject wildcard entries, paths, user information, query strings, and fragments, allow only required methods and `Content-Type`, omit credentials, handle preflight before JSON parsing, and vary responses by `Origin`.
- [X] T005 [P] Define browser-safe strict Zod contracts in `web/src/api/schemas.ts` with tests in `web/src/api/schemas.test.ts` for chat and approval requests/responses and all trace variants; preserve these data-model constraints: `message` is a “non-empty string”; chat `userId` is a “non-empty string” and “Browser-scoped API user identifier”; `conversationId` is a “string, optional”; `requestId` is a “string” and an “Opaque server-generated identifier returned in the response body and X-Request-Id”; `answer` is a “string” and is “Present for HTTP 200 only”; `trace` is a “typed event array” of “Ordered route/thought/plan/critique/action/observation/summarize/fallback events”; and `metrics` are “existing chat metrics” and “Validated metrics returned with either accepted chat outcome.” Include a safe labelled fallback for unknown trace types without accepting malformed known variants.
- [X] T006 [P] Create the semantic application shell and shared styles in `web/src/App.tsx` and `web/src/styles/app.css`; include the 4 px spacing tokens, light/dark semantic colors, responsive layout, visible keyboard focus, reduced-motion handling, and distinct empty, loading, and error states from `.github/instructions/design.instructions.md`.

**Checkpoint**: Workspace builds, shared boundaries are defined, and cross-origin requests have a constrained policy.

---

## Phase 3: User Story 1 - Send and review an OpsPilot chat (Priority: P1)

**Goal**: Send messages to `/chat`, show the answer, and reuse the conversation identifier.

**Independent Test**: With a deterministic API and valid API URL supplied to the client, submit a message, verify the answer is displayed, submit a second message using the returned conversation identifier, and verify sanitized recoverable handling of malformed or failed responses.

### Tests for User Story 1

- [X] T007 [P] [US1] Add failing client and state tests in `web/src/api/client.test.ts` and `web/src/state/chat-state.test.ts` for a valid HTTP 200 answer, conversation reuse, malformed response data, preserved draft, and sanitized recoverable errors.
- [X] T008 [P] [US1] Extend `src/http/server.test.ts` to verify successful `/chat` responses return the same `requestId` in the JSON body and `X-Request-Id` header.

### Implementation for User Story 1

- [X] T009 [P] [US1] Implement validated chat requests and sanitized transport errors in `web/src/api/client.ts`; send to the configured API base URL's `/chat` endpoint and accept the browser-scoped `userId` and optional `conversationId`.
- [X] T010 [P] [US1] Implement pure chat lifecycle transitions in `web/src/state/chat-state.ts` for idle, loading, success, and recoverable error states; retain the active `conversationId` and operator draft on failure.
- [X] T011 [US1] Implement the accessible transcript and composer in `web/src/components/Chat.tsx`; render successful answers, distinguish empty/loading/error states, and prevent duplicate submissions while a request is pending.
- [X] T012 [P] [US1] Add the request identifier to successful `/chat` responses and set the matching `X-Request-Id` header in `src/http/server.ts` without changing the existing chat response fields.
- [X] T013 [US1] Mount the chat workflow in `web/src/App.tsx`, passing the configured API URL and browser `userId` through the client boundary and showing an actionable configuration state when either is unavailable.

**Checkpoint**: A deterministic HTTP 200 chat can be sent and continued without losing the conversation identifier.

---

## Phase 4: User Story 2 - Inspect typed reasoning (Priority: P1)

**Goal**: Let the operator reveal the ordered, typed trace associated with an answer.

**Independent Test**: Render a fixture containing route, thought, plan, critique, action, observation, summarize, and fallback events; verify each is labelled and ordered, empty traces show an empty message, and unknown future types do not break rendering.

### Tests for User Story 2

- [X] T014 [US2] Add failing `node:test` coverage in `web/src/components/TraceDisclosure.test.ts` for event order, each supported event type and its structured fields, the empty state, and safe rendering of an unknown event.

### Implementation for User Story 2

- [X] T015 [US2] Implement the semantic, keyboard-operable trace disclosure in `web/src/components/TraceDisclosure.tsx`; render supported events in response order with type-specific fields and use the schema fallback for unknown variants.
- [X] T016 [US2] Integrate `TraceDisclosure` into `web/src/components/Chat.tsx` for each assistant answer, preserving accessible names, focus behavior, and the empty-trace state.

**Checkpoint**: An operator can reveal a trace for an answer without changing or reordering the returned events.

---

## Phase 5: User Story 3 - Decide a pending approval (Priority: P1)

**Goal**: Persist proposed operational mutations as approval intents, execute them only after an explicit decision, and represent HTTP 202 as a decision card.

**Independent Test**: With a deterministic strategy proposing `open_incident` or `resolve_incident`, verify `/chat` returns 202 without changing operational data; approve once and verify a persisted result, repeat the decision without a second mutation, deny another intent without executing it, and reject an opposite decision with 409. Verify the web card reflects pending, success, and recoverable-failure states.

### Tests for User Story 3

- [X] T017 [P] [US3] Add failing policy and idempotency tests in `src/services/approval-service.test.ts` for approve, deny, repeated identical decisions, opposite terminal decisions, and unknown approval IDs.
- [X] T018 [P] [US3] Add failing SQLite tests in `src/store/sqlite-ops-store.test.ts` for persisted pending intents, atomic approved mutation/result storage, denial without mutation, retries without duplicate execution, and opposite-decision conflicts.
- [X] T019 [P] [US3] Add failing agent tests in `src/agents/tools.test.ts`, `src/agents/production-graph.test.ts`, and `src/agents/plan-and-execute.test.ts` to prove mutating tool proposals are persisted rather than executed, only one pending mutation is accepted per request, and read-only tools remain available.
- [X] T020 [P] [US3] Extend `src/http/server.test.ts`, `src/store/sqlite-request-store.test.ts`, and `src/services/request-stats-service.test.ts` for HTTP 202/decision responses, sanitized errors and conflicts, migration of an existing request database without losing requests or trace events, and `pending_approval` being counted as a completed non-error request.
- [X] T021 [P] [US3] Add failing browser tests in `web/src/api/client.test.ts`, `web/src/state/chat-state.test.ts`, and `web/src/components/ApprovalCard.test.ts` for the HTTP 202 outcome, approve/deny submission, duplicate-submit locking, terminal state display, and recoverable retry errors.

### Implementation for User Story 3

- [X] T022 [US3] Define approval schemas and the store boundary in `src/store/approval-store.ts`; preserve these data-model constraints verbatim: `approvalId` is an “opaque identifier” and “Server-generated ID for one immutable pending intent”; `requestId` is a “string” and the “Originating chat request ID”; `conversationId` is a “string” and the “Conversation in which the operation was proposed”; `operation` is an “enum”, initially `open_incident` or `resolve_incident`, and is “never supplied or modified by the decision client”; `arguments` are an “operation-specific strict object” and are “Persisted server-side, validated by the existing operation input schema”; `summary` is a “non-empty string” and a “Human-readable description derived from validated operation arguments”; `status` is an “enum” of `pending`, `approved`, or `denied`, and “terminal states cannot transition again”; `createdAt` is an “ISO timestamp” and the “Time the intent is persisted”; `decidedAt` is an “ISO timestamp or null” and is “Set once when a terminal decision commits”; and `result` is a “validated operation result or null” and is “Stored with the decision so a retry returns the prior result without re-executing the mutation.”
- [X] T023 [P] [US3] Implement approval table initialization, intent persistence, and an atomic decision/action transaction in `src/store/sqlite-ops-store.ts`; use `node:sqlite`, validate stored rows, persist the allow-listed operation and arguments server-side, and return a saved result for an identical retry without re-running the mutation.
- [X] T024 [US3] Implement the approval domain service in `src/services/approval-service.ts`; validate approve/deny input, delegate to the store boundary, and translate unknown IDs and opposite terminal decisions into domain errors.
- [X] T025 [P] [US3] Pass a request-scoped approval-intent callback through `src/agents/index.ts`, `src/agents/production-graph.ts`, `src/agents/react.ts`, `src/agents/plan-and-execute.ts`, and `src/agents/tools.ts`; gate only `open_incident` and `resolve_incident`, leave read-only tools and `forget_preference` unchanged, reject further mutations after one pending intent, and return a pending marker without applying side effects.
- [X] T026 [P] [US3] Add `pending_approval` to request completion schemas and SQLite constraints in `src/store/request-store.ts` and `src/store/sqlite-request-store.ts`; persist HTTP 202 completion time, trace, and available metrics, keep it out of error counts, and migrate existing `requests` tables without losing request or `trace_events` rows.
- [X] T027 [US3] Implement the `/chat` HTTP 202 response and `POST /approvals/:approvalId` decision route in `src/http/server.ts`; return the approval identifier and summary without a completed answer, return the resulting state on decision, and map malformed input, missing approvals, conflicts, and unexpected failures to sanitized HTTP responses.
- [X] T028 [P] [US3] Extend `web/src/api/client.ts` to validate and distinguish HTTP 200 from HTTP 202 outcomes and to submit exactly `{ "decision": "approve" | "deny" }` to the configured API's approval route; do not send operation names or arguments from the browser.
- [X] T029 [US3] Implement pending approval state transitions and the accessible decision card in `web/src/state/chat-state.ts` and `web/src/components/ApprovalCard.tsx`; display the server summary, disable both choices during submission, show approved/denied states, and preserve context with a safe recovery action on failure.
- [X] T030 [US3] Integrate HTTP 202 handling into `web/src/components/Chat.tsx` and `web/src/App.tsx`; render a distinct approval card rather than a completed answer, attach the trace disclosure, and prevent duplicate decisions while retaining the card after recoverable errors.

**Checkpoint**: A proposed mutation cannot run before approval; approve/deny, retries, conflicts, and the HTTP 202 UI state are verifiable independently.

---

## Phase 6: User Story 4 - Configure the API connection (Priority: P1)

**Goal**: Let the operator configure and retain the API base URL and use it consistently for chat and approval requests.

**Independent Test**: Set a valid API base URL through the settings gear, reload the application, and verify the saved URL is selected and used by the next chat request; verify malformed URLs and CORS/network failures produce actionable sanitized errors.

### Tests for User Story 4

- [X] T031 [US4] Add failing settings tests in `web/src/state/settings.test.ts` and `web/src/components/SettingsDialog.test.ts` for URL validation, persistence across reloads, a stable browser-scoped `userId`, accessible labels, and actionable invalid-URL feedback.

### Implementation for User Story 4

- [X] T032 [US4] Implement browser settings validation and persistence in `web/src/state/settings.ts`; preserve these data-model constraints verbatim: `apiBaseUrl` is a “URL string” and an “Absolute HTTP(S) API origin or base path; no credentials, query, or fragment. Trailing slashes are normalized before endpoint paths are appended”; `userId` is an “opaque string” and a “Browser-generated stable identifier required by the current chat contract; not an authenticated principal”; and `theme` is an optional local display preference with values `system`, `light`, or `dark`, and “defaults to system preference.”
- [X] T033 [US4] Implement the labelled settings gear and dialog in `web/src/components/SettingsDialog.tsx`; allow viewing and saving the validated API base URL, report recoverable validation errors, manage focus accessibly, and never describe the browser `userId` as authentication.
- [X] T034 [US4] Integrate persisted settings into `web/src/App.tsx` and `web/src/styles/app.css`; use the selected base URL consistently for chat and approval calls, keep the composer unavailable until configured, apply the selected/system theme, and retain settings after reload.

**Checkpoint**: The operator can change the API connection, reload, and continue using that same connection without a fallback to another API.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Validate the deployed path, accessibility, privacy, and project-wide quality gates.

- [X] T035 Update `specs/017-war-room-web/quickstart.md` with the actual workspace commands, exact-origin CORS configuration, static-host fallback requirement for `/opspilot/`, trusted API access-boundary warning, and reproducible approval validation steps.
- [X] T036 Run `npm run web:build`, `npm run typecheck`, and `npm test`; validate direct navigation and refresh under `/opspilot/`, trace and approval flows, keyboard/focus behavior, dark/light themes, narrow layouts, reduced motion, and sanitized errors in the browser, then record the verified scenarios in `specs/017-war-room-web/quickstart.md`.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: Complete T001 before T002; the workspace manifest and scripts precede the web entry point.
- **Foundational (Phase 2)**: Begins after setup and blocks story implementation. T003 precedes T004; T005 and T006 can proceed alongside CORS work.
- **User Stories (Phases 3–6)**: Stories can be developed in parallel after the foundation when their listed integration dependencies are respected.
- **Polish (Phase 7)**: Depends on the stories selected for release; T036 follows all final implementation and documentation updates.

### User Story Dependencies

- **US1 (P1)**: Starts after the foundation. Its client can be tested with an injected valid API URL; a usable operator workflow also needs US4 settings.
- **US2 (P1)**: Trace component and fixture tests are independent; integrating the disclosure into the transcript depends on US1's chat component.
- **US3 (P1)**: Approval service, SQLite behavior, request-status migration, and tool gating can be developed after the foundation. Final chat/card integration depends on US1 and reuses US2's trace disclosure.
- **US4 (P1)**: Settings logic and dialog can be developed after the foundation; mounting them into the final app depends on the US1 application shell.

### Within Each User Story

- Add or update focused tests before implementation and verify the missing behavior fails.
- Keep browser and server boundaries strict and validated; keep storage effects behind stores.
- Complete component/service behavior before integrating it into `App.tsx` or HTTP routes.
- Treat approval gating and atomic decision persistence as release blockers for any chat deployment that can invoke mutating operational tools.

### Parallel Opportunities

- After setup, T003, T005, and T006 touch separate files; T004 follows the CORS tests.
- For US1, T007 and T008 are independent test changes. After those tests, T009, T010, and T012 are separable client, state, and server changes.
- For US3, T017–T021 are independent focused test files and can be authored in parallel. T026 request-status migration can proceed separately from approval store/service work; T028 browser client work can proceed alongside T027's HTTP implementation against the documented contract.
- For US4, T032 establishes the settings storage contract before T033 builds the dialog; T034 integrates both.

## Parallel Examples

### User Story 1

```text
Task T007: Add browser chat client and state tests in web/src/api/client.test.ts and web/src/state/chat-state.test.ts
Task T008: Add requestId HTTP contract tests in src/http/server.test.ts

After those tests:
Task T009: Implement the browser chat API client in web/src/api/client.ts
Task T010: Implement pure chat state transitions in web/src/state/chat-state.ts
Task T012: Add requestId body/header behavior in src/http/server.ts
```

### User Story 2

```text
Task T014: Add typed trace rendering tests in web/src/components/TraceDisclosure.test.ts
Task T015: Implement the disclosure in web/src/components/TraceDisclosure.tsx
Task T016: Integrate it into web/src/components/Chat.tsx after US1 provides the transcript
```

### User Story 3

```text
Run together after the foundation:
Task T017: Approval service tests in src/services/approval-service.test.ts
Task T018: SQLite approval tests in src/store/sqlite-ops-store.test.ts
Task T019: Agent gate tests in src/agents/tools.test.ts and src/agents/production-graph.test.ts
Task T020: HTTP/request statistics tests in src/http/server.test.ts and src/store/sqlite-request-store.test.ts
Task T021: Browser approval tests in web/src/api/client.test.ts and web/src/components/ApprovalCard.test.ts

After the shared approval contract is established:
Task T023: Implement SQLite approval transactions in src/store/sqlite-ops-store.ts
Task T026: Migrate request statuses in src/store/sqlite-request-store.ts
Task T028: Implement browser approval calls in web/src/api/client.ts
```

### User Story 4

```text
Task T031: Add settings validation, persistence, and dialog tests

After the settings tests:
Task T032: Implement persistence in web/src/state/settings.ts
Then:
Task T033: Implement the dialog in web/src/components/SettingsDialog.tsx
```

## Implementation Strategy

### Safe MVP

1. Complete Setup and Foundational phases.
2. Deliver US1 chat together with the minimum US4 API configuration required to operate it.
3. Include US3's approval gate and decision flow before exposing any mutating operational tool; CORS is not authorization and does not replace the deployment's trusted access boundary.
4. Deliver US2 trace inspection as part of the initial operator experience or the next increment; it is independently testable but integrated with chat.
5. Validate each increment independently, then run all project quality gates.

### Incremental Delivery

1. Setup + Foundational → workspace, CORS, shared contracts, and accessible shell.
2. US1 + minimum US4 → configurable chat MVP.
3. US2 → ordered typed reasoning disclosure.
4. US3 → 202 approval card and single-use persisted mutation workflow; required before operational writes are exposed.
5. Complete US4 theme/settings integration and cross-cutting browser validation.

## Notes

- `[P]` marks tasks that can proceed in parallel without editing the same files or depending on incomplete work.
- `[US#]` maps each story task to its acceptance scenarios in `spec.md`.
- Every task includes an explicit implementation or test path; SQLite migration must preserve existing request and trace data.
- CORS is only a browser-origin policy. Approval routes must remain protected by the deployment's independent trusted access boundary.

## Phase 8: Convergence

- [X] T037 Add a decorative settings gear beside the accessible label in `web/src/App.tsx` per plan: web application design (partial)
- [X] T038 Record verified browser validation scenarios in `specs/017-war-room-web/quickstart.md` per T036 (partial)
