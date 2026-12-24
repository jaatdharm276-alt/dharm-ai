import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import nextConfig from "../next.config.mjs";
import { buildCsp } from "../lib/csp.mjs";

const proxySource = await readFile(new URL("../proxy.js", import.meta.url), "utf8");
const rootLayout = await readFile(new URL("../app/layout.js", import.meta.url), "utf8");
const localRuntimeSource = await readFile(new URL("../app/dharm/local-ai/page.jsx", import.meta.url), "utf8");

test("baseline security headers remain enforced without duplicate static CSP", async () => {
  const rules = await nextConfig.headers();
  const headers = rules.flatMap((rule) => rule.headers);
  const names = new Set(headers.map((header) => header.key.toLowerCase()));
  assert.ok(!names.has("content-security-policy"));
  assert.ok(!names.has("content-security-policy-report-only"));
  for (const name of ["x-content-type-options", "x-frame-options", "strict-transport-security", "referrer-policy", "permissions-policy"]) {
    assert.ok(names.has(name), name);
  }
});

test("production CSP uses a per-response nonce and strict-dynamic", () => {
  const policy = buildCsp("dGVzdC1ub25jZQ==", false);
  assert.match(policy, /script-src 'self' 'nonce-dGVzdC1ub25jZQ==' 'strict-dynamic'/);
  assert.doesNotMatch(policy, /script-src[^;]*unsafe-inline/);
  assert.doesNotMatch(policy, /script-src[^;]*'unsafe-eval'/);
  for (const directive of ["object-src 'none'", "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'", "upgrade-insecure-requests"]) {
    assert.ok(policy.includes(directive), directive);
  }
});

test("unsafe-eval is development-only", () => {
  assert.match(buildCsp("bm9uY2U=", true), /script-src[^;]*'unsafe-eval'/);
  assert.doesNotMatch(buildCsp("bm9uY2U=", false), /'unsafe-eval'/);
});

test("Hugging Face current regional model download hosts are allowed", () => {
  const policy = buildCsp("bm9uY2U=", false);
  for (const host of [
    "https://huggingface.co",
    "https://hf.co",
    "https://cas-server.xethub.hf.co",
    "https://cas-server.xethub-eu.hf.co",
    "https://transfer.xethub.hf.co",
    "https://transfer.xethub-eu.hf.co",
    "https://us.aws.cdn.hf.co",
    "https://us.gcp.cdn.hf.co",
    "https://cdn-lfs-us-1.hf.co",
    "https://cdn-lfs-eu-1.hf.co",
  ]) {
    assert.ok(policy.includes(host), host);
  }
});

test("local model initialization uses Android-compatible engine with bounded loading", () => {
  for (const source of [
    "const RUNTIME_TIMEOUT_MS = 60_000;",
    "const MODEL_STALL_TIMEOUT_MS = 90_000;",
    "const MODEL_LOAD_TIMEOUT_MS = 8 * 60_000;",
    "webllm.CreateMLCEngine(MODEL_ID,",
    "Promise.race([initPromise, stallPromise, timeoutPromise])",
    "rejectStall(new Error(",
  ]) {
    assert.ok(localRuntimeSource.includes(source), `missing runtime guard: ${source}`);
  }
  assert.ok(!localRuntimeSource.includes("new Worker("), "runtime should not use the failing external module worker");
});


test("local inference keeps Hindi instructions and bounded WebLLM decoding controls", () => {
  const promptMatch = localRuntimeSource.match(/const SYSTEM_PROMPT = `([\\s\\S]*?)`;/);
  assert.ok(promptMatch, "local system prompt must be declared as a template literal");
  const systemPrompt = promptMatch[1].replace(/\\s+/g, " ").trim();

  // Assert stable intent, not exact prose: prompt wording may be improved without
  // forcing unrelated CI failures for harmless Hindi copy edits.
  assert.match(systemPrompt, /DHARM AI/);
  assert.match(systemPrompt, /उपयोगकर्ता की भाषा/);
  assert.match(systemPrompt, /हिंदी/);
  assert.match(systemPrompt, /केवल उसी का उत्तर/);
  assert.match(systemPrompt, /एक बात केवल एक बार/);
  assert.match(systemPrompt, /दोहराना मना है/);
  assert.match(systemPrompt, /पक्की जानकारी नहीं है/);
  assert.match(systemPrompt, /web search, tools और internet access नहीं हैं/);

  const optionsMatch = localRuntimeSource.match(/const GENERATION_OPTIONS = Object\\.freeze\\(\\{([\\s\\S]*?)\\}\\);/);
  assert.ok(optionsMatch, "generation options must remain an immutable object");
  const options = optionsMatch[1];
  for (const [key, value] of [
    ["temperature", "0.25"],
    ["top_p", "0.85"],
    ["repetition_penalty", "1.12"],
    ["frequency_penalty", "0.35"],
    ["presence_penalty", "0.05"],
    ["max_tokens", "192"],
  ]) {
    assert.match(options, new RegExp(`\\\\b${key}\\\\s*:\\\\s*${value}\\\\b`), `missing WebLLM decoding control: ${key}`);
  }
  assert.match(localRuntimeSource, /\\.{3}GENERATION_OPTIONS/);
});


test("local inference trims repeated Hindi sentences and stops duplicate streaming output", () => {
  assert.ok(localRuntimeSource.includes("function trimRepeatedSentences(text)"));
  assert.ok(localRuntimeSource.includes("const cleaned = trimRepeatedSentences(full)"));
  assert.ok(localRuntimeSource.includes("interruptGenerate?.()"));
  assert.ok(localRuntimeSource.includes("Stopped repeated output — local only"));
  assert.ok(localRuntimeSource.includes("सामान्य प्रश्न का उत्तर अधिकतम 2 छोटे वाक्यों में दो"));
});

test("proxy forwards nonce-bearing CSP to Next rendering and browser", () => {
  assert.match(proxySource, /requestHeaders\.set\("Content-Security-Policy", csp\)/);
  assert.match(proxySource, /requestHeaders\.set\("x-nonce", nonce\)/);
  assert.match(proxySource, /response\.headers\.set\("Content-Security-Policy", csp\)/);
  assert.match(rootLayout, /await headers\(\)/);
});
