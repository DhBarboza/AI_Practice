import cors from "cors";
import type { RequestHandler } from "express";

function parseOrigin(value: string): string {
  if (value.includes("?") || value.includes("#")) {
    throw new Error(
      "OPSPILOT_CORS_ORIGINS entries must be exact HTTP(S) origins.",
    );
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(
      "OPSPILOT_CORS_ORIGINS entries must be exact HTTP(S) origins.",
    );
  }

  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username.length > 0 ||
    url.password.length > 0 ||
    url.pathname !== "/" ||
    url.search.length > 0 ||
    url.hash.length > 0
  ) {
    throw new Error(
      "OPSPILOT_CORS_ORIGINS entries must be exact HTTP(S) origins.",
    );
  }

  return url.origin;
}

export function parseCorsOrigins(raw: string | undefined): string[] {
  if (raw === undefined || raw.trim().length === 0) return [];

  const entries = raw.split(",").map((entry) => entry.trim());
  if (entries.some((entry) => entry.length === 0)) {
    throw new Error("OPSPILOT_CORS_ORIGINS contains an empty origin.");
  }

  return [...new Set(entries.map(parseOrigin))];
}

export function createCorsMiddleware(
  origins: readonly string[],
): RequestHandler {
  const allowedOrigins = new Set(origins);
  return cors({
    origin(origin, callback) {
      callback(null, origin !== undefined && allowedOrigins.has(origin));
    },
    methods: ["POST", "OPTIONS"],
    allowedHeaders: ["Content-Type"],
    optionsSuccessStatus: 204,
  });
}
