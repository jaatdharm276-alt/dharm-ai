import test from "node:test";
import assert from "node:assert/strict";
import { resolveRequestMemories } from "../lib/orion-request-memory.mjs";

test("an explicitly denied tenant context keeps only local relevant memory", async () => {
  const localMemories = [
    { text: "DHARM AI Phase 1 acceptance tests", category: "project" },
    { text: "Favourite breakfast recipe", category: "personal" },
  ];
  const result = await resolveRequestMemories(
    new Request("https://example.test/api/dharm/chat"),
    localMemories,
    "DHARM AI Phase 1 acceptance",
    null,
  );
  assert.equal(Array.isArray(result), true);
  assert.equal(result.some(item => item.text === "DHARM AI Phase 1 acceptance tests"), true);
  assert.equal(result.some(item => item.text === "Favourite breakfast recipe"), false);
});
