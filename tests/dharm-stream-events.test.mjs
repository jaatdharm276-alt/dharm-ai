import test from "node:test";
import assert from "node:assert/strict";
import { getDharmAssistantDelta } from "../lib/dharm-stream-events.mjs";

test("returns only assistant text deltas", () => {
  assert.equal(getDharmAssistantDelta({ choices: [{ delta: { content: "Namaste" } }] }), "Namaste");
});

test("ignores internal agent lifecycle metadata", () => {
  assert.equal(getDharmAssistantDelta({ orion_status: { stage: "reasoning", detail: "internal status" } }), "");
});

test("ignores malformed and non-text events", () => {
  assert.equal(getDharmAssistantDelta(null), "");
  assert.equal(getDharmAssistantDelta({ choices: [{ delta: { content: 42 } }] }), "");
});
