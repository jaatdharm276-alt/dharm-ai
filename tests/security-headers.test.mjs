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
  const promptStart = localRuntimeSource.indexOf("const SYSTEM_PROMPT = `");
  assert.notEqual(promptStart, -1, "local system prompt must be declared");
  const promptBodyStart = promptStart + "const SYSTEM_PROMPT = `".length;
  const promptEnd = localRuntimeSource.indexOf("`;", promptBodyStart);
  assert.ok(promptEnd > promptBodyStart, "local system prompt must be a closed template literal");
  const systemPrompt = localRuntimeSource.slice(promptBodyStart, promptEnd).replace(/\s+/g, " ").trim();

  // Check durable intent, not exact prose, so harmless copy edits do not break CI.
  for (const concept of [
    "DHARM AI",
    "उपयोगकर्ता की भाषा",
    "हिंदी",
    "केवल उसी का उत्तर",
    "एक बात केवल एक बार",
    "दोहराना मना है",
    "पक्की जानकारी नहीं है",
    "web search, tools और internet access नहीं हैं",
  ]) {
    assert.ok(systemPrompt.includes(concept), `missing system-prompt requirement: ${concept}`);
  }

  for (const setting of [
    "temperature: 0.25",
    "top_p: 0.85",
    "repetition_penalty: 1.12",
    "frequency_penalty: 0.35",
    "presence_penalty: 0.05",
    "max_tokens: 192",
    "...GENERATION_OPTIONS",
  ]) {
    assert.ok(localRuntimeSource.includes(setting), `missing WebLLM decoding control: ${setting}`);
  }
});


test("local inference trims repeated Hindi sentences and stops duplicate streaming output", () => {
  assert.ok(localRuntimeSource.includes("function trimRepeatedSentences(text)"));
  assert.ok(localRuntimeSource.includes("const cleaned = trimRepeatedSentences(full)"));
  assert.ok(localRuntimeSource.includes("interruptGenerate?.()"));
  assert.ok(localRuntimeSource.includes("Stopped repeated output — local only"));
  assert.ok(localRuntimeSource.includes("सामान्य प्रश्न का उत्तर अधिकतम 2 छोटे वाक्यों में दो"));
});

test("local inference rejects empty streams instead of reporting a successful blank answer", () => {
  assert.ok(localRuntimeSource.includes("let receivedChunks = 0"));
  assert.ok(localRuntimeSource.includes("if (!full.trim())"));
  assert.ok(localRuntimeSource.includes("मॉडल ने stream समाप्त की"));
  assert.ok(localRuntimeSource.includes("Model को Unload करके दोबारा Load करें"));
  assert.ok(localRuntimeSource.includes("Array.isArray(rawContent)"));
});

test("proxy forwards nonce-bearing CSP to Next rendering and browser", () => {
  assert.match(proxySource, /requestHeaders\.set\("Content-Security-Policy", csp\)/);
  assert.match(proxySource, /requestHeaders\.set\("x-nonce", nonce\)/);
  assert.match(proxySource, /response\.headers\.set\("Content-Security-Policy", csp\)/);
  assert.match(rootLayout, /await headers\(\)/);
});
