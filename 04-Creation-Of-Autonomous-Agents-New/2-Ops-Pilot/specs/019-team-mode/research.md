# Research: Bounded Team Incident Workflow

**Date**: 2026-12-08  
**Feature**: [spec.md](./spec.md)

## Research Scope

Repository research was sufficient to resolve the implementation choices. The installed stack and established patterns are visible in `package.json` and the existing production graph, tool, approval, trace, and web modules. No new dependency or external integration is needed; no unresolved technical clarification remains.

## Decisions

### 1. Integrate team mode as a production-graph strategy

**Decision**: Implement the team workflow as a `ReasoningStrategy` in `src/team/` and register it in the existing production graph. Add `team` to automatic route decisions and to explicit `/chat` strategy overrides.

**Rationale**: The production graph already routes through an injectable strategy registry and supplies a request-scoped context and approval callback. Reusing this boundary keeps team and non-team requests on the same response, trace, persistence, and approval paths.

**Alternatives considered**:
- A separate `/team` endpoint: rejected because the specification requires a `team` route and the existing `/chat` contract already carries strategy selection.
- Duplicating context preparation and response persistence inside the team module: rejected because those concerns already belong to the production graph.

**Repository evidence**: [`src/agents/production-graph.ts`](../../src/agents/production-graph.ts), [`src/http/server.ts`](../../src/http/server.ts), [`src/agents/index.ts`](../../src/agents/index.ts).

### 2. Use a request-scoped LangGraph state as the blackboard

**Decision**: Store request context, role contributions, operation/approval outcomes, and handoff count in the team workflow state. Keep the workflow bounded to one chat invocation and do not add persistence.

**Rationale**: The existing production graph uses `Annotation.Root` and `StateGraph` for validated, request-scoped state transitions. The feature needs a shared state and repeated supervisor-to-role transitions, not durable team memory.

**Alternatives considered**:
- A process-global or persisted blackboard: rejected because it risks cross-request data mixing and is not required by the specification.
- A free-form loop with state outside the graph: rejected because it obscures the requested shared state and complicates testing transitions and handoff counting.

**Repository evidence**: [`src/agents/production-graph.ts`](../../src/agents/production-graph.ts), [`src/agents/production-graph.test.ts`](../../src/agents/production-graph.test.ts).

### 3. Validate structured supervisor and role results

**Decision**: Define strict Zod schemas for supervisor decisions (`next`, `brief`), role-specific results, blackboard state, and handoff events. Call `.withStructuredOutput` with the supervisor decision schema; constrain `next` to `finish` after the eighth handoff.

**Rationale**: The repository validates graph inputs, route decisions, and reasoning results with strict Zod schemas and uses `withStructuredOutput` for route and plan decisions. A finish-only schema at the cap prevents malformed model output from causing a ninth dispatch.

**Alternatives considered**:
- Parsing an unstructured text response to choose a role: rejected because it cannot enforce the dispatch boundary as reliably.
- Treating invalid model output as an executor dispatch or silently choosing a default role: rejected because either could cause an unintended operational action.

**Repository evidence**: [`src/agents/types.ts`](../../src/agents/types.ts), [`src/agents/production-graph.ts`](../../src/agents/production-graph.ts), [`src/agents/plan-and-execute.ts`](../../src/agents/plan-and-execute.ts), [`src/agents/model.ts`](../../src/agents/model.ts).

### 4. Enforce role capabilities with explicit tool allowlists

**Decision**: The analyst can receive read-only alert, incident-history, runbook, and provider-status tools, the planner receives no tools, and the executor receives only incident operations. Reuse current tool handlers and the injected approval callback. Do not expose mutating incident tools to the executor if an approval context is unavailable.

**Rationale**: The existing `createOpsTools` factory combines read-only and mutating tools. Read-only incident history supports the factual analyst briefing, while incident mutation handlers already call `ApprovalContext.recordIntent`; reusing them preserves validation and approval semantics while explicit allowlists prevent unauthorized actions.

**Alternatives considered**:
- Give every role the existing complete tool list and rely on prompts: rejected because prompt instructions do not enforce tool access.
- Reimplement incident operations inside `src/team/`: rejected because it would duplicate state mutation and approval behavior.
- Reuse the general plan-and-execute tool set unchanged: rejected because it also exposes alert, runbook, provider-status, and memory operations outside the executor's incident-only remit.

**Repository evidence**: [`src/agents/tools.ts`](../../src/agents/tools.ts), [`src/agents/types.ts`](../../src/agents/types.ts), [`src/services/approval-service.ts`](../../src/services/approval-service.ts), [`src/http/server.ts`](../../src/http/server.ts).

### 5. Count role dispatches, not supervisor decisions

**Decision**: Increment the counter exactly once when dispatching a role. Permit no more than eight such dispatches; after the eighth role returns, allow one completion-only supervisor decision, which does not dispatch another role.

**Rationale**: This implements the specification's definition of a handoff as one supervisor-to-role dispatch. It allows a final summary while enforcing the hard cap independently of repeated role selection.

**Alternatives considered**:
- Count each supervisor response: rejected because a completion decision would consume the role-handoff budget.
- Count only distinct roles: rejected because repeating a role could evade the limit.

### 6. Extend the existing typed trace and generic disclosure

**Decision**: Add `handoff` to the shared strict trace union and the web's recognized trace schema. Record one event per actual dispatch with the supervisor source, selected role destination, and brief. Keep the existing “Ver raciocínio” ordered-list renderer unless focused tests reveal that generic field rendering is insufficient.

**Rationale**: The server trace is used for redaction and request persistence, while the web schema preserves known event shapes and the disclosure displays event type and fields generically. A typed union prevents valid handoffs from being rejected or treated as unknown.

**Alternatives considered**:
- Encode handoffs as `thought` or `observation`: rejected because it loses a machine-readable event type.
- Add a separate team trace view: rejected because the current disclosure already renders ordered typed fields.

**Repository evidence**: [`src/agents/types.ts`](../../src/agents/types.ts), [`src/store/request-store.ts`](../../src/store/request-store.ts), [`src/obs/trace-redaction.ts`](../../src/obs/trace-redaction.ts), [`web/src/api/schemas.ts`](../../web/src/api/schemas.ts), [`web/src/components/TraceDisclosure.tsx`](../../web/src/components/TraceDisclosure.tsx), [`specs/017-war-room-web/contracts/war-room-ui.md`](../017-war-room-web/contracts/war-room-ui.md).

### 7. Extend all route schemas without changing storage

**Decision**: Add `team` to the shared route decision used by request records, as well as the HTTP override, logger metadata, and web request schema. No SQLite migration is expected.

**Rationale**: Request-store route validation is derived from `RouteDecisionSchema`; adding the route there updates the accepted persisted value without changing the table layout. The logger and browser maintain separate explicit route enums and must be updated too.

**Alternatives considered**:
- Store team as an unrelated route string or omit it from request metrics: rejected because that would make route reporting and validation inconsistent.

**Repository evidence**: [`src/store/request-store.ts`](../../src/store/request-store.ts), [`src/obs/logger.ts`](../../src/obs/logger.ts), [`src/http/server.ts`](../../src/http/server.ts), [`web/src/api/schemas.ts`](../../web/src/api/schemas.ts).

## Resolved Clarifications

- Supervisor completion is represented by `next: "finish"`; its `brief` is the final user-facing summary.
- At the handoff cap, the supervisor receives a finish-only decision schema. No ninth role can be selected or invoked.
- The handoff cap applies to dispatches, not tool calls. Existing per-strategy/tool limits remain independently enforced.
- Approval-pending executor results stop further team dispatches and flow through the existing HTTP 202 approval behavior.
