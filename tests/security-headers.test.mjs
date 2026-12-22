import test from "node:test";
import assert from "node:assert/strict";
import nextConfig, { CSP_POLICY } from "../next.config.mjs";

test("security headers enforce CSP instead of report-only", async () => {
  const rules = await nextConfig.headers();
  const headers = rules.flatMap((rule) => rule.headers);
  const names = new Set(headers.map((header) => header.key.toLowerCase()));

  assert.ok(names.has("content-security-policy"));
  assert.ok(!names.has("content-security-policy-report-only"));
  assert.ok(names.has("x-content-type-options"));
  assert.ok(names.has("x-frame-options"));
  assert.ok(names.has("strict-transport-security"));
  assert.ok(names.has("referrer-policy"));
  assert.ok(names.has("permissions-policy"));
});

test("CSP blocks object embedding, framing, and unsafe base/form targets", () => {
  assert.match(CSP_POLICY, /object-src 'none'/);
  assert.match(CSP_POLICY, /frame-ancestors 'none'/);
  assert.match(CSP_POLICY, /base-uri 'self'/);
  assert.match(CSP_POLICY, /form-action 'self'/);
  assert.match(CSP_POLICY, /upgrade-insecure-requests/);
  assert.match(CSP_POLICY, /default-src 'self'/);
});
