# Research: Request Statistics

## Decisions

### Time window

- **Decision**: Interpret `since` as a relative duration with positive integer `m`, `h`, or `d` units. Default to `24h` and cap at `30d`.
- **Rationale**: This supports the supplied `since=24h` form, provides a useful default, and bounds the scan over persisted requests.
- **Alternatives considered**: Accepting arbitrary timestamps was rejected because it complicates validation and does not match the requested duration form. An unlimited duration was rejected because it makes query work unbounded.

### Request selection and grouping

- **Decision**: Filter by inclusive `startedAt` between the calculated cutoff and the current time. Retrieve only statistics fields through `RequestStore`; group by route and model, retaining null-valued groups.
- **Rationale**: Request start time gives a consistent cohort even when requests are in progress. A narrow store read avoids exposing or copying request content and keeps database access behind the existing interface.
- **Alternatives considered**: Filtering by completion time was rejected because in-progress requests would disappear from request totals. Dropping null route/model values was rejected because it would undercount requests that failed before selection.

### Errors and token totals

- **Decision**: Count `error` and `timeout` statuses as errors. Sum actual persisted `promptTokens` and report separate counts for requests with and without a reported prompt-token value.
- **Rationale**: These are the persisted lifecycle and token fields available today; no estimates or completion-token usage should be invented.
- **Alternatives considered**: Treating every non-`ok` request as an error was rejected because `in_progress` is not a failure. Reusing estimated context metrics was rejected because those are not provider-reported prompt-token usage.

### Latency percentiles

- **Decision**: Use nearest-rank percentiles over ascending, non-null `latencyMs` values from completed requests; return null when no values exist.
- **Rationale**: Nearest-rank is deterministic, easy to independently verify, and does not interpolate latency values that were never observed.
- **Alternatives considered**: Linear interpolation was rejected because it creates fractional values not represented by observed requests. Including in-progress or null-latency requests was rejected because they have no completed latency sample.

### Cost

- **Decision**: Treat a model identifier ending in `:free` (case-insensitive) as cost zero. Since there is no persisted paid price or cost data, paid and unidentified models remain unpriced. Set an aggregate's cost to null if any included request is unpriced and report the unpriced-request count.
- **Rationale**: This implements the requested free-model rule without inventing token prices or presenting incomplete costs as zero. The policy was confirmed by the user.
- **Alternatives considered**: Estimating paid cost from prompt tokens was rejected because model pricing and completion-token counts are unavailable. Reporting zero for all unconfigured models was rejected as financially misleading.

### Persistence and implementation

- **Decision**: Reuse the existing SQLite `requests` table, add an idempotent index on `started_at`, and expose a time-bounded projection through `RequestStore`. Perform grouping and percentiles in a pure service.
- **Rationale**: This follows existing Node.js SQLite and layered-service patterns, minimizes database exposure, and allows service tests to verify exact semantics without SQLite.
- **Alternatives considered**: A new database/table or direct SQL in the controller was rejected because all required request data is already persisted and those options would add coupling without value.

## Risks and Constraints

- Historical records may include unknown model IDs or nullable metrics; output explicitly identifies unpriced and unreported values.
- A 30-day range can still include many requests. The indexed start time and narrow row projection bound query work, while p50/p95 sorting remains proportional to the selected sample size.
- Cost remains incomplete until a future requirement provides authoritative prices and sufficient token usage data.
