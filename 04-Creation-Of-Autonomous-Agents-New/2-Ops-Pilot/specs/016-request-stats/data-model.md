# Data Model: Request Statistics

## Statistics Query

| Field | Type | Required | Validation / meaning |
|---|---|---:|---|
| `since` | duration string | No | Positive integer plus `m`, `h`, or `d`; defaults to `24h`; maximum `30d`. |
| `from` | ISO 8601 timestamp | Derived | Inclusive cutoff equal to the request time minus `since`. |
| `to` | ISO 8601 timestamp | Derived | Inclusive end equal to the current request time. |

The window uses request `startedAt`. A row is included exactly when `from <= startedAt <= to`.

## Statistics Summary

The top-level `totals` object and each route/model group contain:

| Field | Type | Meaning |
|---|---|---|
| `requests` | non-negative integer | All matching request records, including `in_progress`. |
| `errors` | non-negative integer | Matching records with status `error` or `timeout`; excludes `in_progress`. |
| `promptTokens` | non-negative integer | Sum of available persisted real prompt-token values; never an estimate. |
| `promptTokenRequests` | non-negative integer | Matching records with a non-null prompt-token value. |
| `unreportedPromptTokenRequests` | non-negative integer | Matching records whose prompt-token value is null. |
| `cost` | non-negative number or null | Zero for all-free priced groups; null if any included request is unpriced. |
| `unpricedRequests` | non-negative integer | Matching requests without a known cost. |
| `p50LatencyMs` | non-negative number or null | Nearest-rank median of available completed-request latencies. |
| `p95LatencyMs` | non-negative number or null | Nearest-rank 95th percentile of available completed-request latencies. |

For percentile `p`, sort non-null `latencyMs` values ascending and select the value at one-based rank `ceil(p * n)`. Empty samples return null.

### Cost rules

- A non-null `modelUsed` ending in `:free`, case-insensitively, has cost `0`.
- Paid and unidentified models have unknown cost in the absence of a configured or persisted price.
- If any request in a summary is unpriced, `cost` is null for that summary; `unpricedRequests` explains why.
- An empty summary has cost `0` and `unpricedRequests: 0`.

## Route and Model Groups

Each `byRoute` entry has a `route` key, which may be null, plus all summary fields. Each `byModel` entry has a `modelUsed` key, which may be null, plus all summary fields. All groups use exactly the same selected request window and metric rules as `totals`.

Groups are deterministically sorted by key, with the null group first.

## Source Records

Statistics use only the persisted request fields `startedAt`, `route`, `modelUsed`, `status`, `promptTokens`, and `latencyMs`. Request text, trace payloads, and failure details are not read into the aggregate or returned.
