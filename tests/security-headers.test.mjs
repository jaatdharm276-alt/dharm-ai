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
    "const MODEL_STALL_TIMEOUT_MS = 5 * 60_000;",
    "const MODEL_LOAD_TIMEOUT_MS = 20 * 60_000;",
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
    "उपयोगकर्ता की भाषा में",
    "हिंदी",
    "सीधा, सही और स्वाभाविक उत्तर",
    "कोई शब्द या वाक्य न दोहराओ",
    "न दोहराओ",
    "जानकारी निश्चित न हो तो साफ बताओ",
    "web search या online tools उपलब्ध नहीं हैं",
  ]) {
    assert.ok(systemPrompt.includes(concept), `missing system-prompt requirement: ${concept}`);
  }

  for (const setting of [
    "temperature: 0.65",
    "top_p: 0.9",
    "repetition_penalty: 1.08",
    "frequency_penalty: 0",
    "presence_penalty: 0",
    "max_tokens: 192",
    "...GENERATION_OPTIONS",
  ]) {
    assert.ok(localRuntimeSource.includes(setting), `missing WebLLM decoding control: ${setting}`);
  }
});


test("local inference uses supported 1.5B model and rejects unusable completions", () => {
  assert.ok(localRuntimeSource.includes("Qwen2.5-1.5B-Instruct-q4f16_1-MLC"));
  assert.ok(localRuntimeSource.includes("stream: false"));
  assert.ok(localRuntimeSource.includes("response?.choices?.[0]?.message?.content"));
  assert.ok(localRuntimeSource.includes("isUsableAnswer"));
  assert.ok(localRuntimeSource.includes("value.trim().length >= 8"));
  assert.ok(localRuntimeSource.includes("दो कोशिशों के बाद भी पढ़ने योग्य उत्तर नहीं दिया"));
  assert.ok(localRuntimeSource.includes("temperature: 0.75"));
  assert.ok(localRuntimeSource.includes("function trimRepeatedSentences(text)"));
  assert.ok(localRuntimeSource.includes('".!?।".includes(character)'));
  assert.ok(localRuntimeSource.includes('character.trim() && !".,!?।;:\\\"\'()[]{}".includes(character)'));
  assert.doesNotMatch(localRuntimeSource, /for await \\(const chunk of stream\\)/);
});

test("Android WebLLM model artifacts use IndexedDB instead of Cache API", () => {
  assert.ok(localRuntimeSource.includes("...webllm.prebuiltAppConfig"));
  assert.ok(localRuntimeSource.includes('cacheBackend: "indexeddb"'));
  assert.ok(localRuntimeSource.includes("appConfig,"));
  assert.ok(localRuntimeSource.includes("browser IndexedDB"));
});

test("local model downloads retry transient failures without clearing cached shards", () => {
  assert.ok(localRuntimeSource.includes("const retryingFetch = async"));
  assert.ok(localRuntimeSource.includes("attempt < 4"));
  assert.ok(localRuntimeSource.includes("response.status !== 429"));
  assert.ok(localRuntimeSource.includes("restoreFetch = () =>"));
  assert.ok(localRuntimeSource.includes("restoreFetch?.()"));
  assert.ok(localRuntimeSource.includes("पहले से cached files अगली बार दोबारा डाउनलोड नहीं होंगी"));
  assert.ok(localRuntimeSource.includes("MODEL_STALL_TIMEOUT_MS = 5 * 60_000"));
  assert.ok(localRuntimeSource.includes("MODEL_LOAD_TIMEOUT_MS = 20 * 60_000"));
});

test("proxy forwards nonce-bearing CSP to Next rendering and browser", () => {
  assert.match(proxySource, /requestHeaders\.set\("Content-Security-Policy", csp\)/);
  assert.match(proxySource, /requestHeaders\.set\("x-nonce", nonce\)/);
  assert.match(proxySource, /response\.headers\.set\("Content-Security-Policy", csp\)/);
  assert.match(rootLayout, /await headers\(\)/);
});
