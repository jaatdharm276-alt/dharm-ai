import test from "node:test";
import assert from "node:assert/strict";
import { isSecondaryProviderFallbackEligible } from "../lib/orion-agent-provider.mjs";

test("secondary provider fallback is eligible for Groq quota exhaustion", () => {
  assert.equal(isSecondaryProviderFallbackEligible({ code: "GROQ_RATE_LIMITED", providerStatus: 429 }), true);
});

test("secondary provider fallback is eligible for auth, transient and server failures", () => {
  for (const status of [401, 403, 408, 425, 500, 502, 503, 504]) {
    assert.equal(isSecondaryProviderFallbackEligible({ providerStatus: status }), true, String(status));
  }
});

test("secondary provider fallback is eligible for network and timeout failures", () => {
  assert.equal(isSecondaryProviderFallbackEligible(new TypeError("fetch failed")), true);
  assert.equal(isSecondaryProviderFallbackEligible({ code: "GROQ_REQUEST_TIMEOUT" }), true);
});

test("secondary provider fallback does not hide malformed requests or caller cancellation", () => {
  for (const status of [400, 404, 413, 415, 422]) {
    assert.equal(isSecondaryProviderFallbackEligible({ providerStatus: status }), false, String(status));
  }
  assert.equal(isSecondaryProviderFallbackEligible({ name: "AbortError", code: "ABORT_ERR" }), false);
  assert.equal(isSecondaryProviderFallbackEligible(null), false);
});

import { callGeminiCompatibleModel } from "../lib/orion-agent-provider.mjs";

test("Gemini adapter preserves OpenAI tool-call history and thought signatures", async () => {
  let request;
  const toolHistory = [
    { role: "user", content: "Find the current weather." },
    {
      role: "assistant",
      content: null,
      tool_calls: [{ id: "call_1", type: "function", function: { name: "search_web", arguments: JSON.stringify({ query: "weather" }) } }],
      extra_content: { google: { thought_signature: "opaque-signature" } },
    },
    { role: "tool", tool_call_id: "call_1", content: JSON.stringify({ results: [] }) },
  ];
  const expectedMessage = {
    role: "assistant",
    content: null,
    tool_calls: [{ id: "call_2", type: "function", function: { name: "calculate", arguments: JSON.stringify({ expression: "2+2" }) } }],
    extra_content: { google: { thought_signature: "next-signature" } },
  };
  const result = await callGeminiCompatibleModel({
    apiKey: "test-key",
    model: "gemini-3.5-flash-lite",
    messages: toolHistory,
    options: { tools: [{ type: "function", function: { name: "calculate" } }], max_tokens: 700, reasoning_effort: "low" },
    fetchImpl: async (url, init) => {
      request = { url, init, body: JSON.parse(init.body) };
      return new Response(JSON.stringify({ choices: [{ message: expectedMessage }] }), { status: 200, headers: { "Content-Type": "application/json" } });
    },
  });
  assert.equal(request.url, "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
  assert.equal(request.init.headers.Authorization, "Bearer test-key");
  assert.deepEqual(request.body.messages, toolHistory);
  assert.equal(request.body.model, "gemini-3.5-flash-lite");
  assert.equal(request.body.max_tokens, 700);
  assert.equal(request.body.reasoning_effort, "low");
  assert.equal(request.body.tools[0].function.name, "calculate");
  assert.deepEqual(result.extra_content, expectedMessage.extra_content);
  assert.deepEqual(result.tool_calls, expectedMessage.tool_calls);
});

test("Gemini adapter reports quota and authentication errors without leaking provider bodies", async () => {
  for (const [status, code] of [[429, "GEMINI_RATE_LIMITED"], [403, "GEMINI_AUTH_REJECTED"], [503, "GEMINI_PROVIDER_UNAVAILABLE"]]) {
    await assert.rejects(
      callGeminiCompatibleModel({
        apiKey: "test-key",
        messages: [{ role: "user", content: "test" }],
        fetchImpl: async () => new Response("sensitive provider payload", { status }),
      }),
      (error) => error.code === code && error.providerStatus === status && !error.message.includes("sensitive"),
    );
  }
});

test("Gemini adapter refuses to call the provider without a configured key", async () => {
  await assert.rejects(
    callGeminiCompatibleModel({ messages: [{ role: "user", content: "test" }], apiKey: "" }),
    (error) => error.code === "GEMINI_KEY_MISSING",
  );
});
