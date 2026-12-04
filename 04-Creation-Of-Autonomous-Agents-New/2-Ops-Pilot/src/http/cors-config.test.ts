import assert from "node:assert/strict";
import { createServer } from "node:http";
import express from "express";
import test from "node:test";
import {
  createCorsMiddleware,
  parseCorsOrigins,
} from "./cors-config.js";

test("parseCorsOrigins accepts exact HTTP(S) origins and normalizes them", () => {
  assert.deepEqual(
    parseCorsOrigins("https://war-room.example, http://localhost:5173/"),
    ["https://war-room.example", "http://localhost:5173"],
  );
});

test("parseCorsOrigins rejects wildcard, paths, credentials, query, fragment and non-HTTP URLs", () => {
  for (const value of [
    "*",
    "https://war-room.example/path",
    "https://user:password@war-room.example",
    "https://war-room.example?token=unsafe",
    "https://war-room.example#fragment",
    "file:///tmp/war-room",
    "https://war-room.example,,https://other.example",
  ]) {
    assert.throws(() => parseCorsOrigins(value), value);
  }
});

async function withCorsServer(
  origins: readonly string[],
  run: (baseUrl: string) => Promise<void>,
): Promise<void> {
  const app = express();
  app.use(createCorsMiddleware(origins));
  app.post("/chat", (_request, response) => response.sendStatus(200));
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  assert.ok(address && typeof address !== "string");

  try {
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

test("CORS answers an allowed preflight without credentials", async () => {
  await withCorsServer(["https://war-room.example"], async (baseUrl) => {
    const response = await fetch(`${baseUrl}/chat`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://war-room.example",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
      },
    });

    assert.equal(response.status, 204);
    assert.equal(
      response.headers.get("access-control-allow-origin"),
      "https://war-room.example",
    );
    assert.match(
      response.headers.get("access-control-allow-methods") ?? "",
      /\bPOST\b/,
    );
    assert.match(
      response.headers.get("access-control-allow-headers") ?? "",
      /content-type/i,
    );
    assert.equal(response.headers.get("access-control-allow-credentials"), null);
    assert.match(response.headers.get("vary") ?? "", /Origin/i);
  });
});

test("CORS does not grant a preflight to an unlisted origin", async () => {
  await withCorsServer(["https://war-room.example"], async (baseUrl) => {
    const response = await fetch(`${baseUrl}/chat`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://attacker.example",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
      },
    });

    assert.equal(response.headers.get("access-control-allow-origin"), null);
    assert.equal(response.headers.get("access-control-allow-credentials"), null);
  });
});
