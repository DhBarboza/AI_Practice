---
description: "Implementation tasks for bounded team mode"
---

# Tasks: Team-Orchestrated Incident Handling

**Input**: Design documents from `/specs/019-team-mode/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/](./contracts/), and [quickstart.md](./quickstart.md)

**Tests**: The specification requires deterministic tests for routing, role restrictions, approvals, the handoff limit, and trace rendering. Write the tests before their implementations and use injected models/roles so the automated suite needs no live provider.

**Organization**: Tasks are grouped by the three user stories from the specification. Every task has an exact file path.

## Format: `- [ ] T### [P?] [Story?] Description`

- **[P]**: The task can run in parallel with other tasks in the same dependency stage because it edits a different file.
- **[Story]**: User-story label: `[US1]`, `[US2]`, or `[US3]`.
- All tasks use the checkbox, sequential ID, optional parallel marker, required story label for story phases, and file path.

## Phase 1: Setup

**Purpose**: Project initialization and basic structure.

No setup tasks are needed: the repository already has the Node.js/TypeScript workspace, LangGraph, Zod, and test/build commands required by this feature. Do not add dependencies.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Define and validate the shared team and trace contracts before implementing any user story.

- [X] T001 [P] Add failing tests for supervisor decisions and blackboard bounds in `src/team/types.test.ts`, including `next` values, non-empty `brief`, `handoffCount` integer `0..8`, and the documented workflow status values.
- [X] T002 [P] Add failing tests for the `team` route and strict handoff event shape in `src/agents/types.test.ts`, including rejection of unsupported destinations and missing required fields.
- [X] T003 [P] Add a failing test that accepts `route: "team"` and rejects payload fields outside the metadata contract in `src/obs/logger.test.ts`.
- [X] T004 Implement strict team decision, role-result, blackboard, and handoff-count schemas in `src/team/types.ts`; keep `next` to `"analyst" | "planner" | "executor" | "finish"`, require non-empty `brief`, constrain `handoffCount` to integer `0..8`, and use statuses `"running" | "finished" | "partial" | "pending_approval"` (depends on T001).
- [X] T005 Add `"team"` to the shared route schema and add the strict handoff trace variant in `src/agents/types.ts`; require `node: "team-supervisor"`, `type: "handoff"`, `source: "supervisor"`, destination `"analyst" | "planner" | "executor"`, and non-empty `brief` (depends on T002 and T004).
- [X] T006 Extend the logger route enum to accept `"team"` without permitting trace or blackboard payloads in `src/obs/logger.ts` (depends on T003).

**Checkpoint**: Shared route, team state, trace event, and logger schemas are validated before story work begins.

---

## Phase 3: User Story 1 - Coordinate an incident response as a team (Priority: P1) 🎯 MVP

**Goal**: Route a chat request through a bounded supervisor/role workflow that shares findings and a plan on the blackboard and returns a truthful result.

**Independent Test**: With injected model and role doubles, select the `team` route, dispatch roles in sequence, verify each receives accumulated blackboard state, and confirm the final answer and handoff trace.

### Tests for User Story 1

> Write these tests first and confirm they fail before implementation.

- [ ] T007 [P] [US1] Add deterministic graph tests for supervisor decisions, shared blackboard updates, finish behavior, and the eight-dispatch ceiling in `src/team/team-graph.test.ts`.
- [ ] T008 [P] [US1] Add production-graph tests for automatic `team` routing, explicit team override, route trace, and unchanged non-team routing in `src/agents/production-graph.test.ts`.
- [ ] T009 [P] [US1] Add `/chat` tests for accepting `strategy: "team"`, persisting the selected route, and preserving existing `reflect` precedence in `src/http/server.test.ts`.
- [ ] T010 [P] [US1] Add role-tool allowlist tests in `src/team/tools.test.ts`: analyst gets read-only alert, incident-history, runbook, and provider-status tools; planner gets no tools; executor gets only `list_incidents`, `open_incident`, and `resolve_incident`; mutating tools are unavailable without an approval context.

### Implementation for User Story 1

- [ ] T011 [P] [US1] Implement the structured supervisor and role runners in `src/team/roles.ts`; call `withStructuredOutput` with the `{ next, brief }` schema, keep analyst output factual, keep planner tool-free, and pass only injected executor tools to the executor (depends on T004 and T007).
- [ ] T012 [P] [US1] Build role-specific allowlists in `src/team/tools.ts` by reusing existing handlers; expose read-only alert, incident-history, runbook, and provider-status tools to the analyst, no tools to the planner, and incident tools to the executor with the existing approval callback; do not expose mutations without that context (depends on T010).
- [ ] T013 [US1] Implement the request-scoped LangGraph blackboard and role dispatch cycle in `src/team/team-graph.ts`; append one handoff event before each actual dispatch, increment once per dispatch, never exceed eight, and return a partial result rather than claiming completion when work remains at the cap (depends on T007, T011, and T012).
- [ ] T014 [P] [US1] Register the team strategy in the existing agent registry and pass the existing operational store through in `src/agents/index.ts` (depends on T013).
- [ ] T015 [P] [US1] Add the team route to production-graph input/routing schemas, automatic route criteria, route trace, and strategy dispatch in `src/agents/production-graph.ts` (depends on T013).
- [ ] T016 [US1] Accept `"team"` in `/chat` strategy override validation and pass it to the production graph in `src/http/server.ts` (depends on T014 and T015).

**Checkpoint**: A team request can complete through the existing `/chat` response path; non-team routes remain available.

---

## Phase 4: User Story 2 - Execute incident work without bypassing safeguards (Priority: P1)

**Goal**: Ensure incident execution is exclusive to the executor, guarded by existing approval behavior, and stops safely when an operation is pending or blocked.

**Independent Test**: Request an incident mutation through team mode; verify it is pending until approval, denial does not execute it, and no later role is dispatched while approval is pending.

### Tests for User Story 2

> Write these tests first and confirm they fail before implementation.

- [ ] T017 [P] [US2] Add graph tests proving pending or blocked executor outcomes stop further role dispatches and are never reported as completed in `src/team/team-graph.test.ts` (depends on T013).
- [ ] T018 [P] [US2] Add an HTTP integration test for the team route that verifies the existing 202 approval response and confirms denial does not mutate incident state in `src/http/server.test.ts` (depends on T012 and T016).

### Implementation for User Story 2

- [ ] T019 [US2] Update team graph terminal handling in `src/team/team-graph.ts` so pending or blocked approval outcomes stop the supervisor loop and produce a truthful pending/partial result without claiming success (depends on T013, T017, and T018).

**Checkpoint**: Only the executor can perform incident operations; approval-required changes cannot bypass approval, and pending work does not trigger another role.

---

## Phase 5: User Story 3 - Inspect team handoffs (Priority: P2)

**Goal**: Render validated handoff events in order in the existing “Ver raciocínio” disclosure.

**Independent Test**: Parse and render a trace containing multiple handoffs; verify each event appears once with its source, destination, and brief while existing event types continue to work.

### Tests for User Story 3

> Write these tests first and confirm they fail before implementation.

- [ ] T020 [P] [US3] Add web schema tests for `strategy: "team"` and valid/invalid `handoff` events in `web/src/api/schemas.test.ts`.
- [ ] T021 [P] [US3] Add a trace disclosure test for ordered handoff rendering with source, destination, and brief in `web/src/components/TraceDisclosure.test.ts`.

### Implementation for User Story 3

- [ ] T022 [US3] Extend the browser request and trace schemas to recognize the team route and strict `handoff` event in `web/src/api/schemas.ts` (depends on T020 and T021).

**Checkpoint**: “Ver raciocínio” renders the new typed event through the existing ordered trace disclosure without regressing prior event types.

---

## Phase 6: Polish & Cross-Cutting Validation

**Purpose**: Verify the full implementation, type safety, web build, and implementation-facing guide.

- [ ] T023 [P] Run the complete test suite with `npm test` from `package.json` and resolve any regressions.
- [ ] T024 [P] Run `npm run typecheck` and `npm run web:build` from `package.json`; resolve backend and browser type/build failures.
- [ ] T025 Reconcile the tested commands, route behavior, approval result, and expected handoff rendering in `specs/019-team-mode/quickstart.md`.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No tasks; the current project dependencies and tooling already satisfy the plan.
- **Foundational (Phase 2)**: T001-T006 establish shared schemas and block all story implementation.
- **User Stories (Phase 3+)**: US1 starts after Phase 2. US2 depends on US1's team graph and `/chat` route. US3 depends on the shared trace schema from Phase 2 and can proceed in parallel with US1/US2 after that checkpoint.
- **Polish (Phase 6)**: Depends on the desired user stories being complete.

### User Story Dependencies

- **User Story 1 (P1)**: Depends on Phase 2; delivers the routed supervisor/role flow.
- **User Story 2 (P1)**: Depends on US1 because it validates the executor's approval lifecycle in the integrated team route.
- **User Story 3 (P2)**: Depends on the foundational handoff schema only; it can be developed in parallel with US1 and US2.

### Parallel Opportunities

- T001, T002, and T003 edit different test files and can run in parallel.
- After Phase 2, US1 tests T007-T010 can be written in parallel. After those tests, role runners T011 and tool allowlists T012 can be implemented in parallel.
- US2 tests T017 and T018 can be written in parallel; graph handling T019 follows them.
- US3 tests T020 and T021 can be written in parallel; browser schema implementation T022 follows them.
- Final validation T023 and T024 can run in parallel after all implementation changes.

## Parallel Examples

### User Story 1

```text
After Phase 2: T007 src/team/team-graph.test.ts
After Phase 2: T008 src/agents/production-graph.test.ts
After Phase 2: T009 src/http/server.test.ts
After Phase 2: T010 src/team/tools.test.ts
After those tests: T011 src/team/roles.ts || T012 src/team/tools.ts
```

### User Story 2

```text
After US1: T017 src/team/team-graph.test.ts || T018 src/http/server.test.ts
After both tests: T019 src/team/team-graph.ts
```

### User Story 3

```text
After Phase 2: T020 web/src/api/schemas.test.ts || T021 web/src/components/TraceDisclosure.test.ts
After both tests: T022 web/src/api/schemas.ts
```

## Implementation Strategy

### MVP First

The safe MVP is **User Story 1 plus the approval guard in User Story 2**. Do not enable incident mutations before the executor allowlist and approval lifecycle are complete. User Story 3 can proceed in parallel, but handoff display is required before the requested feature is fully delivered.

### Incremental Delivery

1. Complete Phase 2 shared schemas.
2. Implement and independently test the core team route and bounded coordination (US1).
3. Complete approval lifecycle and denial/pending tests before enabling the team route for state-changing incident work (US2).
4. Add and verify browser handoff rendering (US3).
5. Run the full tests, typecheck, and web build.

## Format Validation

All task rows use the required checkbox and sequential task ID. User-story tasks include the matching `[US1]`, `[US2]`, or `[US3]` label; `[P]` appears only where tasks touch separate files and have no unresolved dependency; each task description includes its exact file path.
