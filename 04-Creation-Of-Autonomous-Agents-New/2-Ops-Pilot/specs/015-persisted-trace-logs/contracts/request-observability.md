# Request Observability HTTP and Log Contract

## `POST /chat`

The request body remains the existing chat request shape: `userId`, `message`, and optional `strategy`, `reflect`, and `conversationId`. Clients do not supply the authoritative request ID.

The server generates an opaque request ID before parsing the body. Every response from this route, including malformed JSON, validation errors, unknown strategies, timeouts, and server errors, MUST:

- include the generated identifier in the `X-Request-Id` response header; and
- include the same value in a top-level `requestId` field in its JSON body.

On success, the corresponding request record stores the validated `userId`, selected graph `route`, `modelUsed`, nullable real `promptTokens`, `latencyMs`, full metrics, and status `ok`. The null token count is retained when the model did not report real usage.

### Success

HTTP `200` retains the existing response fields and adds `requestId`:

```json
{
  "requestId": "req-<opaque-id>",
  "answer": "Existing answer field",
  "trace": [],
  "metrics": {},
  "conversationId": "Existing conversation ID"
}
```

`trace`, `metrics`, and `conversationId` retain their existing schemas and structure; trace payloads redact credential values.

### Errors

Existing status codes and error meanings remain unchanged. The response bodies gain `requestId`:

| Status | Meaning | Example body |
|---:|---|---|
| 400 | Malformed or invalid body | `{ "requestId": "...", "issues": [] }` |
| 404 | Unknown conversation | `{ "requestId": "...", "error": "Unknown conversation" }` |
| 422 | Unknown strategy | `{ "requestId": "...", "error": "Unknown strategy" }` |
| 503 | Models unavailable | `{ "requestId": "...", "error": "Models unavailable", "trace": [] }` |
| 504 | Chat execution timed out | `{ "requestId": "...", "error": "Request timed out" }` |
| 500 | Other internal error | `{ "requestId": "...", "error": "Internal server error" }` |

Responses MUST NOT expose raw exceptions, credentials, or provider response bodies.

## `GET /requests/:id`

### Found

HTTP `200` returns the request record and ordered trace:

```json
{
  "requestId": "req-<opaque-id>",
  "userId": "user-1",
  "route": "react",
  "modelUsed": "test-model",
  "promptTokens": 12,
  "latencyMs": 12,
  "status": "ok",
  "startedAt": "2026-12-02T20:00:00.000Z",
  "completedAt": "2026-12-02T20:00:01.000Z",
  "httpStatus": 200,
  "metrics": {},
  "failureCategory": null,
  "trace": [
    { "node": "router", "type": "route", "route": "react", "reason": "..." }
  ]
}
```

The example's metric and trace fields are illustrative; responses use the existing metrics and trace schemas. `trace` is an array ordered by persisted sequence. Payloads are structured and secret-redacted. An in-progress record has `completedAt`, `httpStatus`, and `metrics` set to null and MUST NOT be presented as a success.

### Not found

An unknown request ID returns HTTP `404` and a generic JSON error:

```json
{ "error": "Request not found" }
```

It MUST NOT return partial data from another request or disclose whether related identifiers exist.

## JSON event log

Each observability event is one JSON object serialized on one physical line. A representative record is:

```json
{
  "timestamp": "2026-12-02T20:00:01.000Z",
  "level": "info",
  "requestId": "req-<opaque-id>",
  "node": "resposta",
  "type": "done",
  "route": "react",
  "tokens": 12
}
```

The successful answer event uses `node: "resposta"`, `type: "done"`, selected `route`, and the real token count (null if unavailable). Trace events may also be logged by node and type. Only the metadata fields defined in the [data model](../data-model.md#log-event) may be emitted. In particular, do not log the request body, trace payload, model answer, credentials, or raw error content.
