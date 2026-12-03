# Feature Specification: Request Statistics

**Feature Branch**: `016-request-stats`

**Created**: 2026-12-02

**Status**: Draft

**Input**: User description: "Crie GET /stats?since=24h sobre requests: total, erros, tokens, custo (:free=O), p50/p95, por rota e modelo"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Review request statistics (Priority: P1)

As an on-call operator, I want a summary of recent requests, errors, prompt tokens, cost, and latency percentiles, so that I can quickly understand OpsPilot activity and performance.

**Why this priority**: A compact overview is the primary purpose of the endpoint and supports routine operational checks without inspecting individual requests.

**Independent Test**: Insert deterministic request records with known timestamps, routes, models, statuses, token counts, and latencies. Request the 24-hour summary and verify aggregate totals, costs, and latency percentiles.

**Acceptance Scenarios**:

1. **Given** requests within and outside the requested time window, **When** an operator requests statistics for `24h`, **Then** only requests started within the last 24 hours are included.
2. **Given** requests with successful, failed, timed-out, and in-progress outcomes, **When** statistics are calculated, **Then** total requests include all of them and errors count only failed and timed-out requests.
3. **Given** requests with unavailable prompt-token counts or latency, **When** statistics are calculated, **Then** unavailable values are not estimated or replaced with zero.
4. **Given** completed requests with known latency values, **When** statistics are calculated, **Then** p50 and p95 use the observed latency values and the documented percentile method.

### User Story 2 - Compare routes and models (Priority: P2)

As an operator diagnosing a change in behavior, I want the same statistics grouped by route and model, so that I can identify where errors, token use, cost, or latency are concentrated.

**Why this priority**: Grouped results make the overview actionable while reusing the same time window and metric definitions.

**Independent Test**: Insert requests across multiple routes and models and verify each grouping contains only its matching records and reports the same metrics as a separately calculated subset.

**Acceptance Scenarios**:

1. **Given** requests handled by multiple routes, **When** statistics are requested, **Then** a route breakdown reports totals, errors, prompt tokens, cost, p50 latency, and p95 latency for each route.
2. **Given** requests handled by multiple models, **When** statistics are requested, **Then** a model breakdown reports the same metrics for each model.
3. **Given** requests that failed before a route or model was selected, **When** statistics are requested, **Then** those requests appear in a null-valued route or model group rather than being silently dropped.

### Edge Cases

- No matching requests produce zero request, error, and token totals, zero cost, empty route/model breakdowns, and null latency percentiles.
- A `since` value that is malformed, non-positive, or greater than the supported maximum returns a client error.
- Requests with nullable token or latency metrics contribute only values that are actually available; the summary also reports how many requests did and did not report prompt tokens.
- A model identifier ending in `:free` has a cost of zero.
- A paid or unknown model without a configured or persisted price has unknown cost; statistics must not represent that unknown cost as zero.
- If any request in an aggregate has unknown cost, the aggregate cost is null and the number of unpriced requests is reported.
- In-progress requests count toward total requests but do not count as errors or latency samples.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST provide `GET /stats` and accept an optional relative `since` duration. When omitted, `since` MUST default to `24h`.
- **FR-002**: The system MUST accept positive integer durations using `m`, `h`, or `d` units, with a maximum supported duration of `30d`; malformed or out-of-range values MUST receive HTTP 400.
- **FR-003**: The system MUST include requests whose `startedAt` is within the interval from the calculated cutoff through the current time, inclusive.
- **FR-004**: The top-level summary MUST report total request count, error count, sum of available real `promptTokens`, counts of requests with and without reported prompt tokens, cost, unpriced-request count, p50 latency, and p95 latency.
- **FR-005**: An error MUST mean a persisted request with status `error` or `timeout`; `in_progress` and `ok` requests MUST NOT count as errors.
- **FR-006**: Token totals MUST sum only available real prompt-token values and MUST NOT substitute estimated tokens or zero for an unavailable per-request value.
- **FR-007**: Latency percentiles MUST use only non-null `latencyMs` values from completed requests and MUST use the nearest-rank method (`ceil(p * n)`, one-based rank) over ascending values. A percentile MUST be null when there are no latency samples.
- **FR-008**: A request using a model identifier with a case-insensitive `:free` suffix MUST have cost zero.
- **FR-009**: Cost for paid or unknown models without a configured or persisted per-request price MUST be unknown. An aggregate MUST report cost as null if any included request has unknown cost, and MUST report the count of such requests.
- **FR-010**: The response MUST include separate route and model breakdowns, each using the same time window, error, token-reporting, cost, and percentile definitions as the top-level summary.
- **FR-011**: Requests without a selected route or model MUST be represented in the corresponding breakdown using a null group key.
- **FR-012**: The response MUST be a stable JSON shape containing the normalized `since`, cutoff and end timestamps, top-level metrics, and route/model breakdown arrays.
- **FR-013**: Statistics MUST be computed from persisted request records and MUST NOT expose request text, trace payloads, credentials, or raw provider errors.
- **FR-014**: Tests MUST cover time filtering, status classification, nullable metrics, nearest-rank percentiles, free and unknown costs, both breakdowns, invalid `since` values, and empty results without live model-provider access.

### Key Entities *(include if feature involves data)*

- **Request statistic**: An aggregate count or metric computed from persisted requests within a relative time window.
- **Route breakdown**: Request statistics grouped by the selected route, including a null group when routing did not occur.
- **Model breakdown**: Request statistics grouped by the selected model, including a null group when a model was not identified.
- **Unpriced request**: A request whose cost cannot be determined from the free-model rule or available price data.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Every statistics response includes totals and both route and model breakdowns for exactly the selected time window.
- **SC-002**: Given deterministic request records, all request, error, and real prompt-token aggregates match an independent calculation exactly.
- **SC-003**: For any non-empty set of available latency samples, p50 and p95 equal the nearest-rank values; with no samples, both are null.
- **SC-004**: Free models always contribute zero cost, while any unpriced request causes the relevant aggregate cost to be null rather than a false zero.
- **SC-005**: Empty windows return a valid response with zero counts, zero token total, zero cost, null percentiles, and empty breakdowns.
- **SC-006**: Invalid or out-of-range `since` values return HTTP 400 without exposing internal errors.

## Assumptions

- The statistics window is based on request start time (`startedAt`), not completion time.
- `tokens` means real prompt tokens because that is the usage value currently persisted by OpsPilot; no completion-token total is available.
- Latency percentiles use persisted `latencyMs` values and exclude requests that have not completed or have no latency value.
- Current request records contain no paid-model price or cost. Therefore only `:free` models can be priced from existing information; all other model costs remain unknown until pricing data is explicitly introduced.
- `cost` is expressed in the same currency as any future configured or persisted prices; this feature does not introduce a currency conversion.
- The endpoint follows the existing deployment access boundary; adding a new authentication model is out of scope.
