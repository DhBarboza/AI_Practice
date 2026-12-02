# HTTP Contract: Model Resilience

## `POST /chat`

The request schema and existing successful response fields remain unchanged.

### `200 OK`

The `ChatResponse` includes a non-empty `metrics.modelUsed` with the configured model identifier that generated the final answer. Router, summary, critic, and other later model calls do not overwrite this metric. The `trace` includes one `"fallback"` event for each reserve activation in the user-facing response path:

```json
{
  "node": "react",
  "type": "fallback",
  "primaryModel": "configured-primary-id",
  "fallbackModel": "configured-reserve-id",
  "failureCategory": "primary_exhausted"
}
```

The event has a strict schema: `failureCategory` is `"primary_exhausted"`, and no raw provider errors or credentials are included. The `node` is the actual graph node that made the model call. Successful primary calls do not add fallback events. `OPENROUTER_MODEL_FALLBACK` is optional; when absent, the primary is used alone.

### `503 Service Unavailable`

If all configured model branches fail after the permitted attempts, return the stable sanitized error shape:

```json
{
  "error": "Models unavailable",
  "trace": [
    {
      "node": "react",
      "type": "fallback",
      "primaryModel": "configured-primary-id",
      "fallbackModel": "configured-reserve-id",
      "failureCategory": "primary_exhausted"
    }
  ]
}
```

`trace` contains only sanitized fallback events collected before exhaustion; it is empty when no reserve was configured. The error response MUST NOT contain `answer`, `metrics`, `modelUsed`, API credentials, raw provider errors, or a fabricated `ChatResponse`.

### Other failures

Existing mappings remain unchanged: invalid requests retain 400/422, unknown conversations retain 404, request timeouts retain 504, and unrelated failures retain 500. Operational tool failures MUST NOT be converted to 503.

## Environment

| Variable | Required | Meaning |
|---|---:|---|
| `OPENROUTER_MODEL` | Yes | Primary model identifier |
| `OPENROUTER_MODEL_FALLBACK` | No | Optional reserve model identifier |
| `OPENROUTER_API_KEY` | Yes | Shared OpenRouter credential; secret and never returned |
