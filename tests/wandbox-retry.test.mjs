import test from "node:test";
import assert from "node:assert/strict";
import { isTransientWandboxRuntimeFailure } from "../lib/dharm-capabilities.mjs";

test("Wandbox OCI process creation exhaustion is classified as transient", () => {
  assert.equal(isTransientWandboxRuntimeFailure({
    compiler_error: "Error: OCI runtime error: crun: clone: Resource temporarily unavailable",
  }), true);
});

test("ordinary compiler errors and user program failures are not retried as infrastructure errors", () => {
  assert.equal(isTransientWandboxRuntimeFailure({ compiler_error: "SyntaxError: invalid syntax" }), false);
  assert.equal(isTransientWandboxRuntimeFailure({ program_error: "ValueError: bad input" }), false);
  assert.equal(isTransientWandboxRuntimeFailure(null), false);
});
