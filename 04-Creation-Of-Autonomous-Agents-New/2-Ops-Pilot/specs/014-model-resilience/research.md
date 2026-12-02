# Research: Model Resilience

## Decisions

### Reserve-model configuration

- **Decision**: Use `OPENROUTER_MODEL_FALLBACK` as the optional reserve-model variable, retaining `OPENROUTER_MODEL` and `OPENROUTER_API_KEY`.
- **Rationale**: `.env.example` already contains `OPENROUTER_MODEL_FALLBACK`; reusing it avoids introducing a second name for the same setting.
- **Alternatives considered**: `OPENROUTER_FALLBACK_MODEL`, which the initial specification assumed before the existing example configuration was inspected. The existing project convention is preferred.

### Retry and fallback composition

- **Decision**: Give the primary three total attempts (the initial call plus two retries), then try the optional reserve once. Apply retry to the primary before fallback composition and preserve the existing HTTP request timeout.
- **Rationale**: Three total attempts provide bounded recovery without multiplying retries across both models. The reserve is not retried, as required by the specification.
- **Alternatives considered**: Retrying both models or retrying the entire graph node. Both can amplify latency and repeat work unrelated to model availability.

The installed versions are `@langchain/core` 1.3.0 and `@langchain/openai` 1.7.0. In this `@langchain/core` version, `Runnable.withRetry` accepts `stopAfterAttempt` and an `onFailedAttempt` callback; the number is the maximum total attempt count, and the implementation uses randomized retry delays. It does not expose a `retryOn` predicate. `Runnable.withFallbacks` tries its fallbacks in order when its wrapped runnable throws, and throws the first failure if all branches fail. Therefore, a small typed adapter around model calls is needed: only transient provider failures should escape into the retry/fallback chain, while invalid configuration and request-validation failures must bypass it. Do not retry the reserve.

### Model identity and fallback trace

- **Decision**: Record the configured model identifier from the specific model branch that completed each invocation, using invocation-local telemetry. Emit a fallback event when the reserve branch is activated, with the graph node supplied by the calling request path. Select `metrics.modelUsed` from the invocation that generated the final answer, not the last model call in the workflow.
- **Rationale**: A request may invoke the router, summarizer, reasoning strategy, and reflection models. The final invocation is not necessarily the answer-producing invocation, and process-global state would mix concurrent requests. Configured identifiers also remain stable if OpenRouter routes a model alias to a provider-specific implementation.
- **Alternatives considered**: Reading a global “last model” value or inferring the configured model solely from provider response metadata. Both can misattribute concurrent or multi-step requests.

The LangChain fallback runnable invokes its primary and fallback branches under the same invocation configuration and propagates child callbacks. Use the request-scoped invocation context to preserve the node attribution and sanitized fallback transition; never include raw provider errors or credentials in that context's public trace.

### Exhausted model handling

- **Decision**: Translate exhausted transient model attempts into a typed `ModelUnavailableError`; map only that error to a stable HTTP 503 response. Preserve fallback events as sanitized diagnostics, without returning a successful `ChatResponse` or `modelUsed`.
- **Rationale**: This preserves existing 400/404/504/500 behavior for validation, conversation, timeout, and unrelated application errors while giving clients a retryable availability status.
- **Alternatives considered**: Mapping all graph failures to 503 or returning a success-shaped response with a placeholder answer. Both misrepresent non-model failures or fabricate a result.

### Out-of-band learning

- **Decision**: Keep the learning reflector asynchronous and non-fatal. Its fallback diagnostics remain out-of-band and do not modify the already assembled `/chat` trace or metrics.
- **Rationale**: The production graph starts learning after assembling the chat response. Waiting for it or mutating the response would change latency and existing failure semantics.
- **Alternatives considered**: Making learning synchronous and adding its events to the user-facing trace. This would change the request behavior beyond the resilience requirement.

## Sources

- Project-installed `@langchain/core` 1.3.0 runnable declarations and implementation (`Runnable.withRetry`, `RunnableWithFallbacks`).
- Project-installed `@langchain/openai` 1.7.0 ChatOpenAI implementation (provider SDK retries are disabled by the integration, so the explicit runnable retry policy remains the retry owner).
- LangChain JavaScript [fault tolerance documentation](https://docs.langchain.com/oss/javascript/langgraph/fault-tolerance) for the distinction between graph-node retries and model-runnable retries.
- LangChain JavaScript [ChatOpenAI integration documentation](https://docs.langchain.com/oss/javascript/integrations/chat/openai) for message and response-metadata behavior.
