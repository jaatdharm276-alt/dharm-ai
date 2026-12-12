import test from "node:test";
import assert from "node:assert/strict";
import { normalizeProviderToolCalls } from "../lib/orion-agent-tool-calls.mjs";

test("preserves valid provider tool calls", () => {
  assert.deepEqual(normalizeProviderToolCalls([
    { id: "call_1", type: "function", function: { name: "calculate", arguments: '{"expression":"2+2"}' } },
  ]), [
    { id: "call_1", type: "function", function: { name: "calculate", arguments: '{"expression":"2+2"}' } },
  ]);
});

test("repairs missing, blank, and duplicate tool-call IDs deterministically", () => {
  const calls = normalizeProviderToolCalls([
    { id: "same", function: { name: "calculate", arguments: "{}" } },
    { id: "same", function: { name: "search_web", arguments: "{}" } },
    { id: "  ", function: { name: "get_india_datetime", arguments: "{}" } },
    { function: { name: "analyze_text", arguments: "{}" } },
  ]);
  assert.deepEqual(calls.map((call) => call.id), [
    "same",
    "orion_tool_call_2",
    "orion_tool_call_3",
    "orion_tool_call_4",
  ]);
  assert.equal(new Set(calls.map((call) => call.id)).size, calls.length);
});

test("converts malformed tool envelopes into bounded, safely rejectable calls", () => {
  const [missing, oversized, malformed] = normalizeProviderToolCalls([
    null,
    { id: "large", function: { name: "calculate", arguments: "x".repeat(16_001) } },
    { id: "bad", function: { name: "  ", arguments: { expression: "2+2" } } },
  ]);
  assert.deepEqual(missing, {
    id: "orion_tool_call_1",
    type: "function",
    function: { name: "unknown_tool", arguments: '{"__invalid_provider_arguments__":true}' },
  });
  assert.equal(oversized.function.arguments, '{"__invalid_provider_arguments__":true}');
  assert.equal(malformed.function.name, "unknown_tool");
  assert.equal(malformed.function.arguments, '{"__invalid_provider_arguments__":true}');
});

test("returns an empty list for a non-array provider response", () => {
  assert.deepEqual(normalizeProviderToolCalls({}), []);
});
