# Data Model: Team Mode

**Feature**: [spec.md](./spec.md)

The team blackboard and role results are request-scoped graph state. They are not written to a new database table. Existing chat responses, request records, approval records, and trace persistence remain the system of record at their current boundaries.

## Entities

### TeamRoute

The execution route selected by the request override or the production router.

| Field | Type | Validation / meaning |
|---|---|---|
| `route` | `"team"` | Added to the shared strategy/route enum. |
| `reason` | Non-empty string | Router explanation, when automatically selected. |
| `override` | Boolean | Indicates explicit strategy selection when emitted in the route trace. |

### TeamSupervisorDecision

One validated supervisor decision per turn.

| Field | Type | Validation / meaning |
|---|---|---|
| `next` | `"analyst" \| "planner" \| "executor" \| "finish"` | Selects one fixed role or terminates the workflow. After eight dispatches only `"finish"` is valid. |
| `brief` | Non-empty string | Instructions for a selected role; for `"finish"`, the user-facing completion summary. |

### TeamBlackboard

Mutable only through validated state updates for a single team invocation.

| Field | Type | Validation / meaning |
|---|---|---|
| `requestContext` | Non-empty string | Existing prepared chat prompt supplied to the team strategy. |
| `findings` | Array of analyst findings | Read-only observations and uncertainties; no proposed actions. |
| `plan` | Optional ordered list of steps | Produced by the planner; descriptive only and does not execute tools. |
| `operationOutcomes` | Ordered array of executor outcomes | Captures actual incident-operation results, including pending approval or failure. |
| `handoffCount` | Integer, `0..8` | Number of role dispatches; increments exactly once before each dispatch. |
| `approvalPending` | Boolean | True when an incident action awaits the existing approval endpoint. |
| `status` | `"running" \| "finished" \| "partial" \| "pending_approval"` | Current workflow lifecycle. |

Request identity, user identity, and approval callback remain in the outer `ReasoningInput`/production graph context; they are not duplicated as mutable blackboard values.

### TeamRoleResult

A discriminated result validated before being added to the blackboard.

| Role | Result | Capability boundary |
|---|---|---|
| `analyst` | Findings and uncertainties | Read-only context and non-incident read-only sources. No plan, incident operation, or action proposal. |
| `planner` | Ordered plan | No tools and no operational side effects. |
| `executor` | Incident-operation outcome and truthful summary | Incident operations only; state-changing operations must use the existing approval callback. |

Malformed role output is rejected before it can change workflow state or authorize a later dispatch.

### TeamHandoffEvent

An event appended immediately before an actual role dispatch.

| Field | Type | Validation / meaning |
|---|---|---|
| `node` | `"team-supervisor"` | Identifies the team coordinator in the shared trace. |
| `type` | `"handoff"` | Discriminant for a role dispatch. |
| `source` | `"supervisor"` | Origin of the dispatch. |
| `destination` | `"analyst" \| "planner" \| "executor"` | Role receiving the brief. |
| `brief` | Non-empty string | The exact validated brief supplied to the selected role. |

The event is ordered with all other trace events and passes through existing redaction and request persistence.

## State Transitions

1. **Initialize**: Create a blackboard from the prepared request context with zero handoffs and status `running`.
2. **Select**: Validate the supervisor's `next` and `brief`.
3. **Dispatch**: If `next` names a role and the count is below eight, append one `TeamHandoffEvent`, increment the count, and invoke only that role.
4. **Update**: Validate and append the role result. If approval is pending, set `pending_approval` and stop dispatching.
5. **Continue**: Return to supervisor selection with the updated blackboard.
6. **Finish**: On `next: "finish"`, set `finished` and use the brief as the response summary.
7. **Handoff limit**: After eight dispatches, constrain the next supervisor decision to `finish`. If work remains, mark the result `partial` and state that remaining work was not executed.
8. **Failure**: Invalid structured output or role data stops execution; it never creates an inferred success or an unauthorized incident operation.

No transition resets `handoffCount`, including when the same role is selected again.
