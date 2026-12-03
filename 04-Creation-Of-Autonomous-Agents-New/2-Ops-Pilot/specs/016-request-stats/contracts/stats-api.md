# Request Statistics API Contract

## `GET /stats`

### Query

| Parameter | Required | Default | Accepted values |
|---|---:|---|---|
| `since` | No | `24h` | Positive integer followed by `m`, `h`, or `d`, up to `30d`. |

Malformed, non-positive, over-maximum, or unknown query parameters return HTTP `400` with a sanitized JSON error.

### Successful response

HTTP `200` returns one summary for the requested interval:

```json
{
  "since": "24h",
  "from": "2026-12-01T20:00:00.000Z",
  "to": "2026-12-02T20:00:00.000Z",
  "totals": {
    "requests": 3,
    "errors": 1,
    "promptTokens": 280,
    "promptTokenRequests": 2,
    "unreportedPromptTokenRequests": 1,
    "cost": null,
    "unpricedRequests": 2,
    "p50LatencyMs": 100,
    "p95LatencyMs": 180
  },
  "byRoute": [
    {
      "route": "react",
      "requests": 2,
      "errors": 0,
      "promptTokens": 280,
      "promptTokenRequests": 2,
      "unreportedPromptTokenRequests": 0,
      "cost": null,
      "unpricedRequests": 1,
      "p50LatencyMs": 100,
      "p95LatencyMs": 180
    },
    {
      "route": null,
      "requests": 1,
      "errors": 1,
      "promptTokens": 0,
      "promptTokenRequests": 0,
      "unreportedPromptTokenRequests": 1,
      "cost": null,
      "unpricedRequests": 1,
      "p50LatencyMs": null,
      "p95LatencyMs": null
    }
  ],
  "byModel": [
    {
      "modelUsed": "vendor/model:free",
      "requests": 1,
      "errors": 0,
      "promptTokens": 100,
      "promptTokenRequests": 1,
      "unreportedPromptTokenRequests": 0,
      "cost": 0,
      "unpricedRequests": 0,
      "p50LatencyMs": 100,
      "p95LatencyMs": 100
    },
    {
      "modelUsed": "vendor/model-paid",
      "requests": 1,
      "errors": 0,
      "promptTokens": 180,
      "promptTokenRequests": 1,
      "unreportedPromptTokenRequests": 0,
      "cost": null,
      "unpricedRequests": 1,
      "p50LatencyMs": 180,
      "p95LatencyMs": 180
    },
    {
      "modelUsed": null,
      "requests": 1,
      "errors": 1,
      "promptTokens": 0,
      "promptTokenRequests": 0,
      "unreportedPromptTokenRequests": 1,
      "cost": null,
      "unpricedRequests": 1,
      "p50LatencyMs": null,
      "p95LatencyMs": null
    }
  ]
}
```

`byRoute` and `byModel` contain every observed group, including null-valued groups. Each entry uses the same metrics and calculation rules as `totals`.

### Metric definitions

- `requests` includes every persisted record started in the time window, including `in_progress`.
- `errors` counts only `error` and `timeout`.
- `promptTokens` sums non-null real prompt-token values; the two accompanying counts show reported and missing values.
- `p50LatencyMs` and `p95LatencyMs` use nearest-rank over non-null completed-request `latencyMs`; no samples produce null.
- A model ending in `:free` has cost zero. Paid or unidentified models are unpriced without price data; any unpriced request makes the group's `cost` null and increments `unpricedRequests`.
- Empty windows return zero counts and token sum, cost zero, null percentiles, and empty breakdown arrays.

### Error response

Invalid query parameters return HTTP `400`:

```json
{ "error": "Invalid statistics query" }
```

No request content, trace payload, or raw exception is returned.
