// Provider adapter is deny-by-default until an atomic owner-approved spend ledger is connected.
import test from "node:test";
import assert from "node:assert/strict";
import { normalizePublicHttpsUrl, runCloudflareBrowserRead } from "../lib/orion-cloud-browser-provider.mjs";

test("Cloudflare Browser Run URL policy accepts only public HTTPS hostnames", () => {
  assert.deepEqual(normalizePublicHttpsUrl("https://example.com/path"), {
    url: "https://example.com/path", host: "example.com",
  });
  for (const url of [
    "http://example.com", "https://127.0.0.1", "https://2130706433",
    "https://[::1]", "https://metadata.google.internal", "https://private.example",
    "https://service.test", "https://hidden.onion", "https://user:pass@example.com",
    "https://example.com:8443",
  ]) assert.throws(() => normalizePublicHttpsUrl(url), undefined, url);
});

test("Cloudflare Browser Run requires authenticated tenant and idempotent task identity", async () => {
  await assert.rejects(runCloudflareBrowserRead({ accountId: "a".repeat(32), apiToken: "x".repeat(32), url: "https://example.com", authorize: async () => ({ allowed: true, approvalId: "x" }) }), /tenant and idempotent task identity/);
});

test("Cloudflare Browser Run denies missing authorization before provider network access", async () => {
  let called = false;
  const fetchImpl = async () => { called = true; throw new Error("must not be called"); };
  await assert.rejects(runCloudflareBrowserRead({
    accountId: "a".repeat(32), apiToken: "x".repeat(32),
    url: "https://example.com", fetchImpl,
  }), /authorization gate is required/);
  await assert.rejects(runCloudflareBrowserRead({
    accountId: "a".repeat(32), apiToken: "x".repeat(32),
    url: "https://example.com", tenantId: "tenant-1", idempotencyKey: "task-denied", authorize: async () => ({ allowed: false }), fetchImpl,
  }), /denied by spend authorization/);
  assert.equal(called, false);
});

test("Cloudflare Browser Run guards host, reads result and closes session", async () => {
  const requests = [];
  const result = await runCloudflareBrowserRead({
    accountId: "a".repeat(32), apiToken: "x".repeat(32), url: "https://example.com", tenantId: "tenant-1", idempotencyKey: "task-1",
    authorize: async (intent) => {
      assert.equal(intent.provider, "cloudflare-browser-run");
      assert.equal(intent.operation, "read");
      return { allowed: true, approvalId: "approval-test-1" };
    },
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      if (options.method === "POST" && url.endsWith("/devtools/browser?targets=true")) {
        const body = JSON.parse(options.body);
        assert.deepEqual(body.guardrails.allowedDomains, ["example.com"]);
        return new Response(JSON.stringify({ success: true, sessionId: "12345678-1234-1234-1234-123456789abc" }), { status: 200 });
      }
      if (options.method === "POST" && url.includes("/script/")) {
        assert.equal(JSON.parse(options.body).library, "playwright");
        return new Response(JSON.stringify({ success: true, result: { title: "Example", text: "Example Domain", url: "https://example.com/" } }), {
          status: 200, headers: { "Content-Type": "application/json", "X-Browser-Ms-Used": "1250" },
        });
      }
      if (options.method === "DELETE") return new Response(null, { status: 200 });
      throw new Error("Unexpected provider request");
    },
  });
  assert.equal(result.title, "Example");
  assert.equal(result.approvalId, "approval-test-1");
  assert.equal(result.browserTimeMs, 1250);
  assert.equal(requests.length, 3);
  assert.equal(requests[2].options.method, "DELETE");
});

test("Cloudflare Browser Run rejects a final URL outside the approved hostname", async () => {
  let closed = false;
  await assert.rejects(runCloudflareBrowserRead({
    accountId: "a".repeat(32), apiToken: "x".repeat(32), url: "https://example.com",
    tenantId: "tenant-1", idempotencyKey: "task-redirect",
    authorize: async () => ({ allowed: true, approvalId: "approval-1" }),
    fetchImpl: async (url, options) => {
      if (url.endsWith("/devtools/browser?targets=true")) return new Response(JSON.stringify({ success: true, sessionId: "12345678-1234-1234-1234-123456789abc" }), { status: 200 });
      if (url.includes("/script/")) return new Response(JSON.stringify({ success: true, result: { url: "https://evil.example/" } }), { status: 200 });
      if (options.method === "DELETE") { closed = true; return new Response(null, { status: 200 }); }
      throw new Error("Unexpected request");
    },
  }), /escaped the approved hostname/);
  assert.equal(closed, true);
});
