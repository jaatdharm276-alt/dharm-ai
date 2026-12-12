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
