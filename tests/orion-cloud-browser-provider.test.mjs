// Provider adapter is deny-by-default until an atomic owner-approved spend ledger is connected.
// Cloud browser tests run in the same CI gate as the workspace security suite.
import test from "node:test";
import assert from "node:assert/strict";
import { normalizePublicHttpsUrl, runCloudflareBrowserRead } from "../lib/orion-cloud-browser-provider.mjs";

test("Cloudflare Browser Run URL policy accepts only public HTTPS hostnames", () => {
  assert.equal(normalizePublicHttpsUrl("https://example.com/path"), "https://example.com/path");
  for (const url of [
    "http://example.com",
    "https://127.0.0.1",
    "https://2130706433",
    "https://[::1]",
    "https://metadata.google.internal",
    "https://private.example",
    "https://service.test",
    "https://hidden.onion",
    "https://user:pass@example.com",
    "https://example.com:8443",
  ]) assert.throws(() => normalizePublicHttpsUrl(url), undefined, url);
});

test("Cloudflare Browser Run denies missing authorization before provider network access", async () => {
  let called = false;
  const fetchImpl = async () => { called = true; throw new Error("must not be called"); };
  await assert.rejects(
    runCloudflareBrowserRead({
      accountId: "a".repeat(32),
      apiToken: "x".repeat(32),
      url: "https://example.com",
      fetchImpl,
    }),
    /authorization gate is required/,
  );
  await assert.rejects(
    runCloudflareBrowserRead({
      accountId: "a".repeat(32),
      apiToken: "x".repeat(32),
      url: "https://example.com",
      authorize: async () => ({ allowed: false }),
      fetchImpl,
    }),
    /denied by spend authorization/,
  );
  assert.equal(called, false);
});

test("Cloudflare Browser Run sends a bounded read-only task only after approval", async () => {
  let request;
  const result = await runCloudflareBrowserRead({
    accountId: "a".repeat(32),
    apiToken: "x".repeat(32),
    url: "https://example.com",
    authorize: async (intent) => {
      assert.equal(intent.provider, "cloudflare-browser-run");
      assert.equal(intent.operation, "read");
      return { allowed: true, approvalId: "approval-test-1" };
    },
    fetchImpl: async (url, options) => {
      request = { url, options };
      return new Response(JSON.stringify({ success: true, title: "Example", text: "Example Domain" }), {
        status: 200,
        headers: { "Content-Type": "application/json", "X-Browser-Ms-Used": "1250" },
      });
    },
  });
  assert.equal(request.url.endsWith("/browser-run/script"), true);
  assert.equal(request.options.method, "POST");
  assert.equal(request.options.headers.Authorization, "Bearer " + "x".repeat(32));
  assert.equal(JSON.parse(request.options.body).library, "playwright");
  assert.equal(result.title, "Example");
  assert.equal(result.approvalId, "approval-test-1");
  assert.equal(result.browserTimeMs, 1250);
});
