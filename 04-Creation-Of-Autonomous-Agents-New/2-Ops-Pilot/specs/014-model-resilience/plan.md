# Implementation Plan: Model Resilience

**Branch**: `014-model-resilience` | **Date**: 2026-12-01 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/014-model-resilience/spec.md`

## Summary

Keep model-backed OpsPilot requests available during transient primary-provider failures with three total primary attempts followed by one optional reserve attempt. Track each reserve activation in request-local trace data, report the configured final-answer model in `metrics.modelUsed`, and map exhausted transient model attempts to a sanitized HTTP 503.

## Technical Context

**Language/Version**: TypeScript ESM on Node.js 24 LTS; strict TypeScript

**Primary Dependencies**: `@langchain/core` ^1.0.0, `@langchain/openai` ^1.0.0, `@langchain/langgraph` ^1.0.0, Zod 4, Express 5

**Storage**: Existing SQLite conversation and operational stores; no new persistent model-state storage

**Testing**: `node:test` through `tsx`; `npm test` and `npm run typecheck`

**Target Platform**: Node.js HTTP service on Linux, using the existing OpenRouter integration

**Project Type**: Web service with model, service, and HTTP controller layers

**Performance Goals**: Allow at most three primary attempts and one reserve attempt per invocation; do not retry the reserve or the full graph. Preserve the existing HTTP request timeout. No new throughput target is introduced.

**Constraints**: Preserve `OPENROUTER_MODEL` and `OPENROUTER_API_KEY`; use optional `OPENROUTER_MODEL_FALLBACK` already present in `.env.example`; never expose credentials or raw provider errors; isolate fallback telemetry per invocation (no cross-request mutable state); return HTTP 503 only for exhausted transient model availability; keep detached learning asynchronous and non-fatal, with diagnostics out-of-band from the assembled chat response.

**Scale/Scope**: One primary and at most one optional reserve model for response-critical model calls. The detached learning reflector retains its asynchronous/non-fatal behavior and reports fallback diagnostics out-of-band. No model registry, routing policy, or persistence feature is added.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Gate | Assessment |
|-----------|------|------------|
| Boundary Security | Validate model configuration and outputs; never expose secrets | Pass: Zod validates configuration and existing HTTP/agent inputs; only configured model IDs and sanitized categories enter telemetry |
| Predictable Domain | Keep I/O at edges and translate domain errors at HTTP/CLI boundaries | Pass: transient-model exhaustion uses a typed domain error translated to HTTP 503; other errors retain existing mappings |
| Layered Architecture | Preserve Model, Service, Controller responsibilities | Pass: model composition stays in the model layer, invocation metadata in agents/services, and status translation in the HTTP controller |
| Verifiable Quality | Deterministic `node:test` tests; typecheck and full test suite | Pass: inject model branches and error categories; no live provider calls are required |
| Versioned Specifications | Keep design and implementation artifacts under `specs/` | Pass: all feature artifacts remain under `specs/014-model-resilience/` |

**Gate Result (pre-research)**: PASS. No constitution exceptions are required.
**Gate Result (post-design)**: PASS. Request-local telemetry, typed model failures, and deterministic tests preserve the constitutional boundaries; no exceptions are required.

## Project Structure

### Documentation (this feature)

```text
specs/014-model-resilience/
├── plan.md              # This file (/speckit-plan command output)
├── research.md          # Phase 0 output (/speckit-plan command)
├── data-model.md        # Phase 1 output (/speckit-plan command)
├── quickstart.md        # Phase 1 output (/speckit-plan command)
├── contracts/
│   └── chat.md          # POST /chat success and model-availability failure contract
└── tasks.md             # Phase 2 output (/speckit-tasks command - NOT created by /speckit-plan)
```

### Source Code (repository root)
```text
.env.example                       # Existing optional reserve-model setting
src/
├── agents/
│   ├── model.ts                    # Resilient model factory and invocation telemetry
│   ├── types.ts                    # Fallback trace and model metric schemas
│   ├── react.ts                    # ReAct model usage and trace propagation
│   ├── plan-and-execute.ts         # Planner/executor model usage and trace propagation
│   ├── reflection.ts               # Critic/revision model usage and trace propagation
│   └── production-graph.ts         # Graph-node trace aggregation and final model metric
├── services/
│   ├── chat-service.ts             # Chat response schema and request metrics
│   └── conversation-summarizer.ts  # Context-node model usage and trace propagation
├── memory/
│   └── learning-reflector.ts       # Out-of-band non-fatal learning diagnostics
└── http/
    ├── server.ts                   # Translate total transient model exhaustion to HTTP 503
    └── server.test.ts              # HTTP status and sanitized response tests

Adjacent `*.test.ts` files cover model configuration, retry/fallback behavior, trace schemas, metrics, and HTTP status mapping.
```

**Structure Decision**: Keep the existing single `src/` project. Extend the centralized model factory and existing model/agent/service/controller seams; reuse the reserve-model variable already documented in `.env.example`; do not add a new package or storage layer.

## Complexity Tracking

No constitution violations require justification.
