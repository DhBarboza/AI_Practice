import type { TraceEvent } from "./types.js";

function formatValue(value: unknown): string {
  return JSON.stringify(value) ?? String(value);
}

export function formatTrace(trace: readonly TraceEvent[]): string {
  return trace
    .map((event, index) => {
      const number = String(index + 1).padStart(2, "0");
      switch (event.type) {
        case "route":
        return `[${number}] ROUTE [${event.node}] ${event.route}: ${event.reason}${event.override ? " [override]" : ""}`;
        case "action":
        return `[${number}] ACTION [${event.node}] ${event.tool}(${formatValue(event.args)})`;
        case "observation":
        return `[${number}] OBSERVATION [${event.node}] ${event.tool}: ${event.content}`;
        case "summarize":
        return `[${number}] SUMMARIZE [${event.node}] messages=${event.messagesSummarized} estimatedTokens=${event.estimatedTokens}`;
        case "fallback":
        return `[${number}] FALLBACK [${event.node}] ${event.primaryModel} -> ${event.fallbackModel} (${event.failureCategory})`;
        case "handoff":
        return `[${number}] HANDOFF [${event.node}] ${event.source} -> ${event.destination}: ${event.brief}`;
        default:
        return `[${number}] ${event.type.toUpperCase()} [${event.node}]: ${event.content}`;
      }
    })
    .join("\n");
}
