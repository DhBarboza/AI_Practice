# Feature Specification: Team-Orchestrated Incident Handling

**Feature Branch**: `019-team-mode`

**Created**: 2026-12-08

**Status**: Draft

**Input**: User description: "Modo equipe em `src/team/`: supervisor com `withStructuredOutput({ next, brief })` sobre um blackboard no estado. Papéis: analista (só leitura, não propõe), planejador (sem tools), executor (incidentes, sem bypass). Evento `handoff` no trace, renderizado no "Ver raciocínio". Rota `team`, teto 8."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Coordinate an incident response as a team (Priority: P1)

As an on-call operator, I want to select team mode for an operational request and have OpsPilot coordinate fact-finding, planning, and incident work, so that a multi-step incident can be handled without losing shared context or confusing analysis with action.

**Why this priority**: Team mode is the primary capability; its value depends on role coordination and a shared view of the incident.

**Independent Test**: Submit a request in team mode to a deterministic supervisor and role agents. Verify that the supervisor dispatches the expected roles, each role sees the shared blackboard, and the final answer reflects the available findings and completed work.

**Acceptance Scenarios**:

1. **Given** a valid chat request selected for the `team` route, **When** team mode runs, **Then** the supervisor selects a role or completion, gives the selected role a brief, and the role receives the current shared blackboard.
2. **Given** an analyst receives a dispatch, **When** it returns its result, **Then** it contributes read-only factual findings and uncertainties without proposing a plan or operational action.
3. **Given** a planner receives the analyst's findings, **When** it returns its result, **Then** it contributes a sequenced plan without invoking tools or changing incident state.
4. **Given** the supervisor determines that the work is complete, **When** team mode finishes, **Then** the response summarizes what was found, what was done, and any remaining or approval-pending work without claiming uncompleted actions succeeded.
5. **Given** a chat request is not selected for team mode, **When** it is handled, **Then** the existing non-team route behavior remains available and unchanged.

### User Story 2 - Execute incident work without bypassing safeguards (Priority: P1)

As an on-call operator, I want incident work to be carried out only by the executor through the existing guarded incident operations, so that team coordination cannot turn an analysis or plan into an unapproved state change.

**Why this priority**: Incident mutations can affect production state; team mode must preserve the application's existing safety and approval behavior.

**Independent Test**: Run scenarios with an incident operation requiring approval, a denied approval, and a non-incident action. Verify only the executor can invoke incident operations, mutations follow existing approval gates, and out-of-scope actions are not executed.

**Acceptance Scenarios**:

1. **Given** a plan requiring an incident operation, **When** the executor is dispatched, **Then** it may use only the supported incident operations and the normal validation, authorization, and approval controls remain in effect.
2. **Given** an incident mutation requires approval, **When** the executor requests it, **Then** the operation remains pending until approved and is not executed if denied.
3. **Given** the planner or analyst is dispatched, **When** either role receives a task, **Then** the planner cannot invoke tools, and the analyst can use only read-only sources outside incident operations; neither can change operational state.
4. **Given** the supervisor or executor attempts to bypass an existing safeguard or perform a non-incident operation, **When** the attempt is evaluated, **Then** the operation is blocked and the final response does not imply it succeeded.

### User Story 3 - Inspect team handoffs (Priority: P2)

As an operator reviewing an answer, I want “Ver raciocínio” to show each handoff in order, so that I can see which role was assigned what brief and follow the team's work.

**Why this priority**: A multi-role flow is only understandable and auditable if its transitions are visible alongside the existing reasoning trace.

**Independent Test**: Return a trace with multiple handoffs between roles and verify that “Ver raciocínio” renders every handoff once, in order, with the selected role and brief.

**Acceptance Scenarios**:

1. **Given** the supervisor dispatches a role, **When** that dispatch is recorded, **Then** the trace contains a typed `handoff` event identifying the source, selected role, and brief.
2. **Given** a response contains `handoff` events, **When** the operator opens “Ver raciocínio”, **Then** each event is shown in trace order with its type, source, destination, and brief.
3. **Given** a trace without handoffs, **When** the operator opens “Ver raciocínio”, **Then** existing trace rendering remains unchanged.

### Edge Cases

- The supervisor returns an unsupported `next` value, an empty brief, or an invalid structured result; no unrecognized role is invoked and the request reports a controlled failure.
- The supervisor selects a role whose required input is not present on the blackboard; the role is not invoked with fabricated data.
- The analyst has insufficient evidence; it reports uncertainty rather than proposing a plan or presenting an inference as a fact.
- The plan contains an operation outside the supported incident capabilities; the executor does not perform it.
- The executor's incident operation fails, is denied, or remains pending approval; the response and trace represent that outcome accurately.
- The supervisor reaches the handoff limit while work remains; it stops dispatching roles and returns the partial status and remaining work.
- A team request can be completed without dispatching a role; the supervisor returns a final response without adding a spurious handoff.
- A handoff brief or blackboard value contains sensitive information; existing trace redaction and logging constraints continue to apply.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST provide a `team` execution route for chat requests and preserve the existing routes for requests that do not use team mode.
- **FR-002**: The team supervisor MUST choose either the next role (`analyst`, `planner`, or `executor`) or completion in the `next` field, and MUST provide a non-empty `brief` with every decision.
- **FR-003**: The team workflow MUST maintain a shared blackboard in its execution state containing the original request and available context, role findings, plan, incident-operation outcomes, and pending or completed approval status.
- **FR-004**: Each dispatched role MUST receive the current blackboard and its supervisor-provided brief; role results MUST be added to the shared state without discarding earlier findings or outcomes.
- **FR-005**: The analyst MUST be limited to read-only information available through its assigned context, the blackboard, and read-only operational queries for alerts, incident history, runbooks, and provider status. Its result MUST contain factual findings and uncertainty only, and MUST NOT propose a plan or operational action.
- **FR-006**: The planner MUST produce a proposed sequence of work from the available context and findings, and MUST NOT have access to tools or perform operational changes.
- **FR-007**: The executor MUST be the only team role permitted to perform incident mutations. It MUST NOT perform operations outside the supported incident capabilities or bypass existing validation, authorization, or approval safeguards.
- **FR-008**: Incident operations that require approval MUST remain subject to the existing approval workflow. A pending operation MUST NOT be represented as completed, and a denied operation MUST NOT be executed.
- **FR-009**: The team workflow MUST permit no more than eight role handoffs for one request. A handoff is one supervisor dispatch to one role; choosing completion does not count. After the eighth dispatch, no further role may be invoked.
- **FR-010**: When the handoff limit is reached with work remaining, the system MUST stop dispatching roles and return a truthful partial result identifying remaining or approval-pending work.
- **FR-011**: Every role dispatch MUST append a `handoff` event to the typed trace in execution order. The event MUST identify the source, destination role, and brief, and MUST be validated as part of the trace.
- **FR-012**: The “Ver raciocínio” view MUST recognize and render `handoff` events in order, showing the source, destination role, and brief without breaking rendering of existing trace event types.
- **FR-013**: Invalid supervisor output, role output, or blackboard data MUST be rejected before it can authorize another role dispatch or incident operation.
- **FR-014**: The team route MUST preserve the existing request and response behavior outside this feature.
- **FR-015**: Application logs MUST NOT include request text, blackboard contents, handoff briefs, trace payloads, or secrets.

### Key Entities *(include if feature involves data)*

- **Team blackboard**: Shared, request-scoped state containing the request context, analyst findings, proposed plan, incident-operation outcomes, and approval status.
- **Team role result**: A validated contribution from the analyst, planner, or executor, with the role identity and its findings, plan, or operation outcome.
- **Handoff event**: An ordered trace entry recording the dispatch source, destination role, and brief supplied for that dispatch.
- **Team route**: The chat execution choice that delegates request handling to the bounded team workflow.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 100% of valid requests using the `team` route enter team mode, and requests using other routes retain their existing route behavior.
- **SC-002**: In all role-boundary test scenarios, the analyst uses read-only information and produces no proposals, the planner invokes no tools, and only the executor can perform incident mutations.
- **SC-003**: In all approval scenarios, no incident mutation executes before required approval, and denied or pending operations are never reported as completed.
- **SC-004**: No request dispatches more than eight roles; when the limit is reached, the response identifies incomplete work rather than claiming completion.
- **SC-005**: 100% of role dispatches appear exactly once as ordered `handoff` events, and the interface renders each event's source, destination, and brief.
- **SC-006**: Team-mode behavior can be verified without requiring unapproved changes to production incident state.

## Assumptions

- The `team` route is available both for explicit route selection and to the existing automatic route selector when a request benefits from coordinated fact-finding, planning, and incident execution.
- The supervisor's `next` value is one of `analyst`, `planner`, `executor`, or `finish`; `brief` is required and non-empty for all decisions.
- The analyst may use read-only operational queries, including incident history, but reports evidence and uncertainty only; it does not propose plans or operational actions and cannot mutate incidents.
- “Executor (incidentes, sem bypass)” means the executor is restricted to existing incident-operation capabilities and must use the current approval workflow for state-changing operations.
- The handoff ceiling counts each role dispatch, including repeated dispatches to the same role, and applies independently to each chat request.
- Team handoff details may appear in the existing reasoning trace, but not in application logs; existing trace redaction continues to apply.
- Team mode does not change the authorization policy or approval requirements of existing incident operations.
- The requested implementation location and structured-output mechanism are retained in the feature input and will be detailed during planning.
