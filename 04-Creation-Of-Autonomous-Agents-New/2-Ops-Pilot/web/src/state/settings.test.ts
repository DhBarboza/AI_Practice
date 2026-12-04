import assert from "node:assert/strict";
import test from "node:test";
import {
  loadSettings,
  normalizeApiBaseUrl,
  SettingsValidationError,
} from "./settings.js";

class MemoryStorage {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

test("API base URLs normalize trailing slashes and preserve a configured path", () => {
  assert.equal(
    normalizeApiBaseUrl("https://api.example/ops/"),
    "https://api.example/ops",
  );
  assert.equal(normalizeApiBaseUrl("http://localhost:3000/"), "http://localhost:3000");

  for (const value of [
    "ftp://api.example",
    "https://user:password@api.example",
    "https://api.example?token=private",
    "https://api.example/#fragment",
    "not a URL",
  ]) {
    assert.throws(() => normalizeApiBaseUrl(value), SettingsValidationError);
  }
});

test("browser user ID and settings persist across reloads", () => {
  const storage = new MemoryStorage();
  const first = loadSettings(storage, () => "browser-stable-id");
  const updated = {
    ...first,
    apiBaseUrl: "https://api.example/ops",
    theme: "dark" as const,
  };
  storage.setItem("opspilot.war-room.settings", JSON.stringify(updated));
  const restored = loadSettings(storage, () => {
    throw new Error("A persisted user ID must be reused.");
  });

  assert.equal(restored.userId, "browser-stable-id");
  assert.equal(restored.apiBaseUrl, "https://api.example/ops");
  assert.equal(restored.theme, "dark");
});
