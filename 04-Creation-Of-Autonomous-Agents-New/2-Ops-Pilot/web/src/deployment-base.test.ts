import assert from "node:assert/strict";
import test from "node:test";
import { resolveDeploymentBase } from "./deployment-base.js";

test("uses the local War Room base without GITHUB_REPOSITORY", () => {
  assert.equal(resolveDeploymentBase(undefined), "/opspilot/");
});

test("uses the repository-prefixed War Room base for GitHub Pages", () => {
  assert.equal(
    resolveDeploymentBase("DhBarboza/AI_Practice"),
    "/AI_Practice/opspilot/",
  );
});

test("rejects malformed GITHUB_REPOSITORY values", () => {
  assert.throws(
    () => resolveDeploymentBase("AI_Practice"),
    /owner\/repository/,
  );
});
