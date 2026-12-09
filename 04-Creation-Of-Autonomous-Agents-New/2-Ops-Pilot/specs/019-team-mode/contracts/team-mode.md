# Contract: Team Mode

This contract extends the existing production graph, `POST /chat`, trace, and War Room contracts. It adds no endpoint or persistent schema.

## 1. Chat Route

`team` is a supported `strategy` value for `POST /chat`. If a request explicitly selects it, the production graph records the route as an override and runs team mode. When `strategy` is absent, the automatic router may select `team` for incident work that requires separate fact-finding, planning, and guarded incident operations. Direct lookups remain eligible for existing routes. Existing non-team routes and response shapes remain unchanged.

```json
{
  "userId": "operator-1",
  "message": "Investigate the active incident and coordinate any required incident follow-up.",
  "strategy": "team"
}
```

The successful response continues to use the current `ChatResponse` shape. Its trace begins with the route event and includes a `handoff` event for each role dispatch. If an incident operation requires approval, the request continues through the existing HTTP 202 approval response instead of claiming the operation completed.

An automatic team decision has this route trace shape; an explicit route selection sets `override` to `true`:

```json
{
  "node": "router",
  "type": "route",
  "route": "team",
  "reason": "The request requires coordinated investigation and incident work.",
  "override": false
}
```

## 2. Supervisor Decision

Each supervisor turn produces a validated structured decision:

```ts
{
  next: "analyst" | "planner" | "executor" | "finish";
  brief: string; // trimmed, non-empty
}
```

- A role value dispatches exactly that role with the brief and current blackboard.
- `finish` dispatches no role; its brief is the final user-facing summary.
- After eight role dispatches, the supervisor decision is constrained to `finish`.
- Invalid decisions are errors; they MUST NOT select an implicit default role.
- If `reflect` and `strategy: "team"` are both supplied, preserve the existing `/chat` precedence for `reflect`.

## 3. Role Capability Contract

| Role | Input | Tools / authority | Output |
|---|---|---|---|
| `analyst` | Current blackboard and brief | Read-only alert and incident-history queries, runbooks, and provider status. No incident mutations or action proposals. | Factual findings and uncertainties. |
| `planner` | Current blackboard and brief | No tools and no operational side effects. | An ordered proposed plan. |
| `executor` | Current blackboard, plan, and brief | Incident-operation allowlist only. Mutations use the existing approval callback; no bypass or unrelated tools. | Actual operation outcomes, including pending/blocked results, without invented success. |

If approval context is unavailable, incident mutation tools are not exposed to the executor. A pending approval stops further team dispatches and uses the existing 202 response contract.

## 4. Handoff Trace Event

One event is appended before each actual role invocation:

```json
{
  "node": "team-supervisor",
  "type": "handoff",
  "source": "supervisor",
  "destination": "analyst",
  "brief": "Collect read-only evidence relevant to the active incident."
}
```

`node`, `type`, `source`, `destination`, and `brief` are required and validated. `destination` is limited to `analyst`, `planner`, or `executor`. No handoff event is emitted for `finish` or for a rejected dispatch.

## 5. Handoff Limit and Completion

- A handoff is one dispatch from the supervisor to one role.
- The count increments once per actual dispatch and MUST NOT exceed eight per request.
- Re-dispatching the same role counts as another handoff.
- The completion decision is not a handoff.
- After handoff eight, no role may run again. The final summary identifies work still incomplete or awaiting approval.

## 6. Trace and War Room

The server trace schema and web trace schema recognize `handoff` as a typed event. “Ver raciocínio” renders the trace in response order and displays the event type, source, destination, and brief. Existing trace types and rendering remain supported. Handoff payloads continue through existing trace redaction and MUST NOT be copied into application logs.

## 7. Validation and Failure

- Chat route and supervisor/role data are validated at their existing application boundaries.
- Invalid supervisor or role output stops the workflow before another role dispatch or incident operation.
- Model or tool failures are not converted into successful outcomes.
- Existing model-unavailable, timeout, request persistence, and approval behavior remains in effect.
