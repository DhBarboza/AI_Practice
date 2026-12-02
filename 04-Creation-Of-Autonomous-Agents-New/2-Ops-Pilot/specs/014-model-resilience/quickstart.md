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
2. A primary that fails once and then succeeds uses only the primary; the reserve is not called.
3. An exhausted primary followed by a successful reserve returns the reserve answer, a `"fallback"` trace event attributed to its graph node, and the reserve identifier in `metrics.modelUsed`.
4. An absent reserve does not cause an additional attempt; after primary exhaustion, `/chat` returns 503.
5. If both configured branches fail, `/chat` returns only the stable sanitized 503 error shape and fallback diagnostics. It has no answer or metrics.
6. Invalid request/configuration and operational-tool failures retain their existing handling and are not reported as exhausted model availability.
7. Concurrent requests do not share model identity or fallback events. Detached learning remains asynchronous and emits diagnostics out-of-band from the chat response.

For deployment configuration, `OPENROUTER_MODEL_FALLBACK` is optional and uses the existing `OPENROUTER_API_KEY`; see `.env.example`. The HTTP request contract is documented in [contracts/chat.md](./contracts/chat.md).
