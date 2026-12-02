import { TraceEventSchema } from "../agents/types.js";
import type { TraceEvent } from "../agents/types.js";

const REDACTED = "[REDACTED]";

const secretPropertyPatterns = [
  /apikey$/,
  /token$/,
  /authorization/,
  /^(?:auth|password|passwd|secret|secrets|clientsecret)$/,
  /credential/,
  /privatekey/,
  /cookie/,
];

const secretAssignmentPattern =
  /\b(api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|passwd|secret|credential|private[_-]?key|authorization)\s*[:=]\s*(['"]?)[^\s,;}'"]+\2/gi;
const bearerPattern = /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi;
const credentialPattern =
  /\b(?:sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9_]{20,}|AKIA[A-Z0-9]{16}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})\b/g;
const privateKeyPattern =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/gi;

function redactString(value: string): string {
  return value
    .replace(secretAssignmentPattern, (_match, name: string) => `${name}=${REDACTED}`)
    .replace(bearerPattern, REDACTED)
    .replace(credentialPattern, REDACTED)
    .replace(privateKeyPattern, REDACTED);
}

function redactValue(value: unknown): unknown {
  if (typeof value === "string") {
    return redactString(value);
  }
  if (Array.isArray(value)) {
    return value.map(redactValue);
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, nestedValue]) => [
      key,
      secretPropertyPatterns.some((pattern) =>
        pattern.test(key.toLowerCase().replace(/[^a-z0-9]/g, "")),
      )
        ? REDACTED
        : redactValue(nestedValue),
    ]),
  );
}

export function redactTraceEvent(event: TraceEvent): TraceEvent {
  return TraceEventSchema.parse(redactValue(event));
}
