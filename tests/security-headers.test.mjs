import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import nextConfig, { CSP_POLICY } from "../next.config.mjs";
import { buildCsp } from "../proxy.js";

const proxySource = await readFile(new URL("../proxy.js", import.meta.url), "utf8");
const rootLayout = await readFile(new URL("../app/layout.js", import.meta.url), "utf8");

test("security headers enforce baseline response headers without a duplicate static CSP", async () => {
  const rules = await nextConfig.headers();
  const headers = rules.flatMap((rule) => rule.headers);
  const names = new Set(headers.map((header) => header.key.toLowerCase()));
  assert.ok(!names.has("content-security-policy"));
  assert.ok(!names.has("content-security-policy-report-only"));
  for (const name of ["x-content-type-options", "x-frame-options", "strict-transport-security", "referrer-policy", "permissions-policy"]) {
    assert.ok(names.has(name), name);
  }
});

test("production CSP uses per-response nonce and strict-dynamic without unsafe script allowances", () => {
  const policy = buildCsp("dGVzdC1ub25jZQ==", false);
  assert.match(policy, /script-src 'self' 'nonce-dGVzdC1ub25jZQ==' 'strict-dynamic'/);
  assert.doesNotMatch(policy, /script-src[^;]*unsafe-inline/);
  assert.doesNotMatch(policy, /script-src[^;]*unsafe-eval/);
  assert.match(policy, /object-src 'none'/);
  assert.match(policy, /frame-ancestors 'none'/);
  assert.match(policy, /base-uri 'self'/);
  assert.match(policy, /form-action 'self'/);
  assert.match(policy, /upgrade-insecure-requests/);
});

test("development-only unsafe-eval is never added to production CSP", () => {
  assert.match(buildCsp("bm9uY2U=", true), /script-src[^;]*unsafe-eval/);
  assert.doesNotMatch(buildCsp("bm9uY2U=", false), /unsafe-eval/);
});

test("Next proxy forwards the nonce-bearing CSP to rendering and browser", () => {
  assert.match(proxySource, /requestHeaders\.set\("Content-Security-Policy", csp\)/);
  assert.match(proxySource, /requestHeaders\.set\("x-nonce", nonce\)/);
  assert.match(proxySource, /response\.headers\.set\("Content-Security-Policy", csp\)/);
  assert.match(rootLayout, /await headers\(\)/);
});

test("legacy CSP policy keeps core framing and object protections", () => {
  assert.match(CSP_POLICY, /object-src 'none'/);
  assert.match(CSP_POLICY, /frame-ancestors 'none'/);
  assert.match(CSP_POLICY, /default-src 'self'/);
});
