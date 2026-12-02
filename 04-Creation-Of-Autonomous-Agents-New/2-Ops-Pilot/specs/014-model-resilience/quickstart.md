# Quickstart: Validate Model Resilience

## Prerequisites

- Node.js 24 LTS and the project dependencies installed.
- No live OpenRouter credentials are required for the deterministic tests. Model behavior must be injected or stubbed.
- Do not read `.env` or put credentials in test fixtures.

## Run validation

```sh
npm test
npm run typecheck
```

## Expected scenarios

1. A successful primary call returns a `ChatResponse` with the primary configured identifier in `metrics.modelUsed` and no fallback event.
2. A transient primary failure followed by recovery within three total attempts uses only the primary; the reserve is not called.
3. After three transient primary failures, the reserve is attempted once. Success returns its answer, a `"fallback"` event attributed to the originating graph node, and the reserve identifier in `metrics.modelUsed`.
4. An absent reserve causes no reserve invocation; after three transient primary failures, `/chat` returns 503 with an empty fallback trace.
5. If the primary and reserve both fail transiently, `/chat` returns only the stable sanitized 503 error shape and fallback diagnostics. It has no answer or metrics.
6. Permanent configuration/request errors and operational-tool failures do not activate or masquerade as model-availability fallback; existing HTTP handling remains unchanged.
7. Concurrent requests do not share model identity or fallback events. Detached learning remains asynchronous and sends sanitized diagnostics out-of-band from the chat response.

For deployment configuration, `OPENROUTER_MODEL_FALLBACK` is optional and uses the existing `OPENROUTER_API_KEY`; see `.env.example`. The HTTP request contract is documented in [contracts/chat.md](./contracts/chat.md).
