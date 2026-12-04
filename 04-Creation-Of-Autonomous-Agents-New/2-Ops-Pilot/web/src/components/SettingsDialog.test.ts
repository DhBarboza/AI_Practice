import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import SettingsDialog from "./SettingsDialog.js";

test("settings dialog labels the API URL and theme controls", () => {
  const html = renderToStaticMarkup(
    createElement(SettingsDialog, {
      apiBaseUrl: null,
      theme: "system",
      onSave() {},
      onClose() {},
    }),
  );

  assert.match(html, /role="dialog"/);
  assert.match(html, /aria-labelledby="settings-title"/);
  assert.match(html, /for="api-base-url"/);
  assert.match(html, /for="theme-choice"/);
  assert.match(html, /Salvar configurações/);
});
