import test from "node:test";
import assert from "node:assert/strict";
import { validateAgentToolArgs, summarizeToolResult } from "../lib/orion-agent-guardrails.mjs";

test("accepts only the declared arguments for each available tool", () => {
  assert.deepEqual(validateAgentToolArgs("get_india_datetime", {}), {});
  assert.deepEqual(validateAgentToolArgs("calculate", { expression: "(2 + 3) * 4" }), { expression: "(2 + 3) * 4" });
  assert.deepEqual(validateAgentToolArgs("search_web", { query: "latest India news" }), { query: "latest India news" });
  assert.throws(() => validateAgentToolArgs("search_web", { query: "news", extra: "unexpected" }), /Unexpected tool argument/);
  assert.throws(() => validateAgentToolArgs("delete_files", {}), /not available/);
});

test("rejects malformed and oversized calculation or search arguments", () => {
  assert.throws(() => validateAgentToolArgs("calculate", { expression: "x".repeat(161) }), /160 character limit/);
  assert.throws(() => validateAgentToolArgs("calculate", { expression: 4 }), /must be a string/);
  assert.throws(() => validateAgentToolArgs("search_web", { query: "x".repeat(501) }), /500 character limit/);
  assert.throws(() => validateAgentToolArgs("search_web", { query: "  " }), /cannot be empty/);
});

test("bounds text and unit conversion inputs", () => {
  assert.throws(() => validateAgentToolArgs("analyze_text", { text: "x".repeat(50_001) }), /character limit/i);
  assert.throws(() => validateAgentToolArgs("convert_units", { value: Infinity, from: "km", to: "m" }), /finite number/);
  assert.throws(() => validateAgentToolArgs("convert_units", { value: 1, from: "km".repeat(20), to: "m" }), /24 character limit/);
});

test("limits specialist roles, task sizes, and duplicate parallel roles", () => {
  assert.throws(() => validateAgentToolArgs("delegate_specialist", { role: "admin", task: "Do it" }), /Unsupported specialist role/);
  assert.throws(() => validateAgentToolArgs("delegate_specialist", { role: "coder", task: "x".repeat(5001) }), /character limit/i);
  assert.throws(() => validateAgentToolArgs("coordinate_specialists", { roles: ["coder", "coder"], task: "Review" }), /distinct supported/);
  assert.deepEqual(validateAgentToolArgs("coordinate_specialists", { roles: ["coder", "security_reviewer"], task: "Review" }), { roles: ["coder", "security_reviewer"], task: "Review" });
});

test("tool output remains valid JSON when bounded", () => {
  const output = summarizeToolResult({ data: "x".repeat(5000) }, 1000);
  const parsed = JSON.parse(output);
  assert.equal(parsed.truncated, true);
  assert.equal(parsed.originalCharacters > 5000, true);
  assert.match(parsed.note, /truncated/);
});

test("preserves compact tool results without truncation", () => {
  assert.equal(summarizeToolResult({ result: 42 }), JSON.stringify({ result: 42 }));
});


test("keeps escaped and Unicode tool output within the exact context budget", () => {
  const result = summarizeToolResult({ data: "\"\\\n😀".repeat(2000) }, 500);
  assert.equal(result.length <= 500, true);
  const parsed = JSON.parse(result);
  assert.equal(parsed.truncated, true);
  assert.equal(typeof parsed.preview, "string");
});

test("prepares only bounded public HTTPS browser actions for user approval", () => {
  assert.deepEqual(
    validateAgentToolArgs("prepare_browser_command", { url: "https://example.com/form", action: "click", selector: "button[type=submit]" }),
    { url: "https://example.com/form", action: "click", selector: "button[type=submit]" },
  );
  assert.deepEqual(
    validateAgentToolArgs("prepare_browser_command", { url: "https://example.com", action: "type", selector: "#name", text: "Dharm" }),
    { url: "https://example.com/", action: "type", selector: "#name", text: "Dharm" },
  );
  assert.throws(() => validateAgentToolArgs("prepare_browser_command", { url: "http://example.com", action: "open" }), /HTTPS/);
  assert.throws(() => validateAgentToolArgs("prepare_browser_command", { url: "https://127.0.0.1", action: "open" }), /Private/);
  assert.throws(() => validateAgentToolArgs("prepare_browser_command", { url: "https://example.com", action: "click" }), /selector/);
  assert.throws(() => validateAgentToolArgs("prepare_browser_command", { url: "https://example.com", action: "type", selector: "#x", text: "x".repeat(1001) }), /character limit/);
  assert.throws(() => validateAgentToolArgs("prepare_browser_command", { url: "https://example.com", action: "delete" }), /Unsupported browser action/);
});

test("blocks alternate numeric IP encodings and reserved destination domains", () => {
  for (const url of [
    "https://127.0.0.1/",
    "https://2130706433/",
    "https://0x7f000001/",
    "https://0177.0.0.1/",
    "https://[::1]/",
    "https://metadata.google.internal/",
    "https://service.example/",
    "https://hidden.onion/",
  ]) {
    assert.throws(
      () => validateAgentToolArgs("prepare_browser_command", { url, action: "open" }),
      /Private, literal-IP and local browser destinations are blocked/,
      url,
    );
  }
});

test("validates bounded DHARM code execution arguments", () => {
  assert.deepEqual(
    validateAgentToolArgs("run_code", { language: "python", code: "print(2)", stdin: "" }),
    { language: "python", code: "print(2)", stdin: "" },
  );
  assert.throws(() => validateAgentToolArgs("run_code", { language: "bash", code: "id" }), /Only Python and JavaScript/);
  assert.throws(() => validateAgentToolArgs("run_code", { language: "python", code: " " }), /1–8,000/);
  assert.throws(() => validateAgentToolArgs("run_code", { language: "python", code: "x".repeat(8001) }), /1–8,000/);
});
test("validates read-only allowlisted API connector arguments", () => {
  assert.deepEqual(
    validateAgentToolArgs("call_external_api", { connector: "open-meteo", path: "/v1/forecast", query: { latitude: "28.6" } }),
    { connector: "open-meteo", path: "/v1/forecast", query: { latitude: "28.6" } },
  );
  assert.throws(() => validateAgentToolArgs("call_external_api", { connector: "open-meteo", path: "//evil.test" }), /path is invalid/);
  assert.throws(() => validateAgentToolArgs("call_external_api", { connector: "open-meteo", path: "/v1/forecast", query: { latitude: 28.6 } }), /short strings/);
});

test("rejects oversized and malformed external connector arguments", () => {
  assert.throws(() => validateAgentToolArgs("call_external_api", { connector: "open-meteo", path: "/v1/forecast", query: { x: "a".repeat(301) } }), /short strings/);
  assert.throws(() => validateAgentToolArgs("call_external_api", { connector: "open-meteo", path: "/v1/forecast/../admin" }), /path is invalid/);
  assert.throws(() => validateAgentToolArgs("call_external_api", { connector: "open-meteo", path: "/v1/forecast/%2e%2e/admin" }), /path is invalid/);
  assert.throws(() => validateAgentToolArgs("call_external_api", { connector: "open-meteo", path: "/v1//forecast" }), /path is invalid/);
});
