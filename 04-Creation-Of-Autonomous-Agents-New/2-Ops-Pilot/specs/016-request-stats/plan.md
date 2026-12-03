# Implementation Plan: Request Statistics

**Branch**: `016-request-stats` | **Date**: 2026-12-02 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/016-request-stats/spec.md`

## Summary

Add `GET /stats?since=24h` to summarize persisted chat requests by time window, route, and model. Keep query validation and aggregation in a service, expose a narrow time-bounded read through the existing request-store interface, and return a Zod-validated response. Sum only real prompt-token usage, compute nearest-rank latency percentiles, count `error` and `timeout` as failures, price `:free` models at zero, and report unknown costs as null rather than estimating them.

## Technical Context

**Language/Version**: TypeScript ESM, Node.js 24 LTS, `strict: true`

**Primary Dependencies**: Express 5.1, Zod 4, Node.js `node:sqlite` `DatabaseSync`; no new dependencies

**Storage**: Existing SQLite `requests` table in the configured `OPSPILOT_DB` database

**Testing**: `node:test` through `tsx`; deterministic service, SQLite store, and HTTP tests

**Target Platform**: Existing Node.js HTTP service on Linux

**Project Type**: Layered TypeScript web service

**Performance Goals**: Bound request scanning to a validated maximum 30-day window; use a `started_at` index for time filtering.

**Constraints**:
- Statistics must be derived from persisted request records only; no model-provider call is allowed.
- The persisted token field represents real prompt tokens only; do not infer completion tokens or substitute estimated context tokens.
- Only `:free` model identifiers have a known price without additional configuration; all other model costs remain unknown.
- Use one shared metric definition for totals and both groupings.
- Preserve existing request persistence and HTTP behavior; add no new authentication model.

**Scale/Scope**: One read-only endpoint, a bounded statistics query, and two breakdowns over existing request records; no new persisted entity.

## Constitution Check

**Pre-design gate: PASS**

- **Boundary Security**: Validate query parameters, persisted rows, and response output with Zod; do not return user or trace payloads.
- **Predictable Domain**: Keep duration parsing and aggregation pure; isolate SQLite reads in the existing store.
- **Layered Architecture**: Implement calculations in `src/services/`, persistence in `src/store/`, and HTTP translation in `src/http/server.ts`.
- **Verifiable Quality**: Add deterministic `node:test` coverage, then run typecheck and the complete test suite.
- **Versioned Specifications**: Keep this plan and design artifacts under `specs/016-request-stats/`.

No constitutional exception is required.

## Design Decisions

- Extend `RequestStore` with a read-only `listStartedBetween(from, to)` method returning only fields needed for statistics: start time, route, model, status, prompt tokens, and latency. Query inclusive UTC timestamps and validate rows before returning them.
- Add an idempotent index on `requests.started_at`; use the existing configured database and do not add a new table or database setting.
- Parse `since` as a positive integer followed by `m`, `h`, or `d`; default to `24h` and cap at `30d`. Compute a single `[from, to]` window per request, with `to` equal to the current time.
- Keep aggregation in a pure service. Count requests by `startedAt`, count `error` and `timeout` as errors, sum available real `promptTokens`, and report both reported and unreported token counts.
- Compute p50/p95 using nearest-rank over non-null completed-request `latencyMs` values. Return null if a group has no latency samples.
- Set cost to zero only for a model ID with a case-insensitive `:free` suffix. Treat paid or unknown model cost as unknown; a summary's cost is null when it includes any unpriced request, and the unpriced count is exposed.
- Return stable `byRoute` and `byModel` arrays, including null-key groups for requests lacking the corresponding metadata. Sort groups deterministically.
- Reject malformed query parameters with HTTP 400 and a sanitized response. Return only aggregate metrics and no request identifiers, content, or trace payloads.

## Project Structure

### Documentation (this feature)

```text
specs/016-request-stats/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
└── contracts/
    └── stats-api.md
```

### Source Code (repository root)

```text
src/
├── http/
│   ├── server.ts                         # Add GET /stats
│   └── server.test.ts                    # Add deterministic HTTP coverage
├── services/
│   ├── request-stats-service.ts          # Query validation and pure aggregation
│   └── request-stats-service.test.ts     # Aggregation and duration tests
└── store/
    ├── request-store.ts                  # Stats row schema and read contract
    ├── sqlite-request-store.ts           # Bounded time-window query and index
    └── sqlite-request-store.test.ts      # Query range and row validation tests
```

**Structure Decision**: Extend the existing single TypeScript service. Reuse the request store and HTTP server, and add one focused service for stats semantics rather than introducing a new persistence store or framework.

## Post-Design Constitution Check

**Gate: PASS**

- Query, database rows, and aggregate output are Zod-validated.
- Statistics logic remains deterministic and side-effect-free; SQLite reads stay behind `RequestStore`.
- The endpoint exposes only aggregates, not request payloads or traces.
- Tests use controlled timestamps and records without live models or network access.
- The time window is capped and indexed; no additional dependency or persistence entity is introduced.
