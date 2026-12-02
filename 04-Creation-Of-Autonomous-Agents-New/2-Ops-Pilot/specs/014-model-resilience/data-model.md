# Data Model: Model Resilience

This feature adds request-time model execution metadata only. It does not persist model configuration, retry state, traces, or metrics to SQLite.

## Model Configuration

| Field | Type | Source | Rules |
|---|---|---|---|
| `primaryModel` | non-empty string | `OPENROUTER_MODEL` | Required; existing deployments remain valid |
| `fallbackModel` | non-empty string or absent | `OPENROUTER_MODEL_FALLBACK` | Optional; absent means primary-only execution |
| `apiKey` | non-empty secret string | `OPENROUTER_API_KEY` | Required for provider calls; never included in traces, metrics, errors, or logs |

Configuration is validated when the model factory is created. Invalid configuration is not a model-availability failure and must not invoke a reserve.

## Model Invocation

An invocation runs against a configured model branch and produces:

| Field | Type | Meaning |
|---|---|---|
| `configuredModel` | non-empty string | Configured identifier of the branch that produced the successful output |
| `node` | non-empty string | Existing graph node responsible for the call |
| `fallbackEvents` | array of `FallbackTraceEvent` | Reserve activations during this invocation |

Invocation telemetry is request-local and must not be stored in module-level mutable state. A chat may contain multiple model invocations. The response-level `modelUsed` is taken from the invocation that generated the final answer.

## Fallback Trace Event

| Field | Type | Validation |
|---|---|---|
| `type` | literal `"fallback"` | Required discriminant |
| `node` | non-empty string | Must identify the originating graph node |
| `primaryModel` | non-empty string | Configured primary identifier |
| `fallbackModel` | non-empty string | Configured reserve identifier |
| `failureCategory` | literal `"primary_exhausted"` | Sanitized category; no raw provider error |

Each reserve activation emits one event, including when the reserve itself fails. If the reserve is unconfigured, no fallback event is emitted.

## Model Usage Metric

`metrics.modelUsed` is the configured identifier of the model branch that generated the final answer. It is required for successful model-backed chat responses. It is not present on the 503 failure response.

## Model Availability Failure

`ModelUnavailableError` represents exhaustion of transient model attempts in the user-facing path. It carries only sanitized fallback events for HTTP translation; provider response bodies and credentials remain internal and are not serialized.

## State Transitions

```text
configured
  -> primary attempt 1
      -> primary success
      -> transient failure -> primary attempt 2
          -> primary success
          -> transient failure -> primary attempt 3
              -> primary success
              -> transient failure -> reserve attempt (if configured)
                  -> reserve success
                  -> reserve failure -> ModelUnavailableError
              -> no reserve -> ModelUnavailableError
      -> non-transient failure -> propagate without retry or reserve
```

The reserve has exactly one attempt. Request-validation and model-configuration failures remain outside the model-availability transition.
