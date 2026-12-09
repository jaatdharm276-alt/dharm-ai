import test from "node:test";
import assert from "node:assert/strict";
import { validateAgentToolArgs } from "../lib/orion-agent-guardrails.mjs";

test("validates read-only GitHub repository inspection arguments", () => {
  assert.deepEqual(
    validateAgentToolArgs("inspect_github_repository", {
      repository: "jaatdharm276-alt/dharm-ai",
      action: "list_files",
    }),
    { repository: "jaatdharm276-alt/dharm-ai", action: "list_files" },
  );
  assert.deepEqual(
    validateAgentToolArgs("inspect_github_repository", {
      repository: "jaatdharm276-alt/dharm-ai",
      action: "read_file",
      path: "app/api/agent/route.js",
    }),
    {
      repository: "jaatdharm276-alt/dharm-ai",
      action: "read_file",
      path: "app/api/agent/route.js",
      start_line: 1,
      end_line: null,
    },
  );
});

test("rejects invalid repositories, actions, and unexpected GitHub tool arguments", () => {
  assert.throws(() => validateAgentToolArgs("inspect_github_repository", {
    repository: "https://github.com/jaatdharm276-alt/dharm-ai",
    action: "list_files",
  }), /owner\/name/);
  assert.throws(() => validateAgentToolArgs("inspect_github_repository", {
    repository: "jaatdharm276-alt/dharm-ai",
    action: "write_file",
  }), /Unsupported repository inspection action/);
  assert.throws(() => validateAgentToolArgs("inspect_github_repository", {
    repository: "jaatdharm276-alt/dharm-ai",
    action: "list_files",
    ref: "main",
  }), /Unexpected tool argument/);
  assert.throws(() => validateAgentToolArgs("inspect_github_repository", {
    repository: "jaatdharm276-alt/dharm-ai",
    action: "read_file",
  }), /file path must be a string/);
});

test("validates GitHub source line ranges to a maximum of 120 lines", () => {
  assert.deepEqual(
    validateAgentToolArgs("inspect_github_repository", {
      repository: "jaatdharm276-alt/dharm-ai",
      action: "read_file",
      path: "app/api/agent/route.js",
      start_line: 101,
      end_line: 220,
    }),
    {
      repository: "jaatdharm276-alt/dharm-ai",
      action: "read_file",
      path: "app/api/agent/route.js",
      start_line: 101,
      end_line: 220,
    },
  );
  assert.throws(() => validateAgentToolArgs("inspect_github_repository", {
    repository: "jaatdharm276-alt/dharm-ai",
    action: "read_file",
    path: "app/api/agent/route.js",
    start_line: 1,
    end_line: 121,
  }), /within 120 lines/);
});
