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
  assert.match(localRuntimeSource, /RUNTIME_TIMEOUT_MS = 60_000/);
  assert.match(localRuntimeSource, /MODEL_STALL_TIMEOUT_MS = 90_000/);
  assert.match(localRuntimeSource, /MODEL_LOAD_TIMEOUT_MS = 8 \\* 60_000/);
  assert.match(localRuntimeSource, /webllm\\.CreateMLCEngine\\(MODEL_ID/);
  assert.doesNotMatch(localRuntimeSource, /new Worker\\(/);
  assert.match(localRuntimeSource, /Promise\\.race\\(\\[initPromise, stallPromise, timeoutPromise\\]\\)/);
  assert.match(localRuntimeSource, /rejectStall\\(new Error/);
});
test("proxy forwards nonce-bearing CSP to Next rendering and browser", () => {
  assert.match(proxySource, /requestHeaders\.set\("Content-Security-Policy", csp\)/);
  assert.match(proxySource, /requestHeaders\.set\("x-nonce", nonce\)/);
  assert.match(proxySource, /response\.headers\.set\("Content-Security-Policy", csp\)/);
  assert.match(rootLayout, /await headers\(\)/);
});
