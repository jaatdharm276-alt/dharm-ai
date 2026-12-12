// Provider adapter is deny-by-default until an atomic owner-approved spend ledger is connected.
import test from "node:test";
import assert from "node:assert/strict";
import { assertPublicDnsResolution, normalizePublicHttpsUrl, runCloudflareBrowserRead } from "../lib/orion-cloud-browser-provider.mjs";

const validGrant = {
  allowed: true, approvalId: "approval-test-1",
  reservationId: "reservation-test-1", maxBrowserMs: 12000,
};

test("Cloudflare Browser Run URL policy accepts only public HTTPS hostnames", () => {
  assert.deepEqual(normalizePublicHttpsUrl("https://example.com/path"), {
    url: "https://example.com/path", host: "example.com",
  });
  assert.deepEqual(normalizePublicHttpsUrl("https://example.com./path"), {
    url: "https://example.com/path", host: "example.com",
  });
  for (const url of [
    "http://example.com", "https://127.0.0.1", "https://2130706433",
    "https://[::1]", "https://metadata.google.internal", "https://private.example",
    "https://service.test", "https://hidden.onion", "https://user:pass@example.com",
    "https://example.com:8443", "https://localhost.", "https://localhost..", "https://127.0.0.1.", "https://127.0.0.1..",
    "https://metadata.google.internal.", "https://service.internal.",
    "https://foo.home.arpa", "https://intranet",
    "https://[::ffff:127.0.0.1]", "https://[2002:7f00:1::1]",
    "https://[2001:20::1]",
  ]) assert.throws(() => normalizePublicHttpsUrl(url), undefined, url);
});

test("Cloudflare Browser Run DNS preflight rejects private and mixed public/private answers", async () => {
  await assert.rejects(
    assertPublicDnsResolution("private.example", async () => [{ address: "10.2.3.4", family: 4 }]),
    /private, reserved or invalid IP/,
  );
  await assert.rejects(
    assertPublicDnsResolution("mixed.example", async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "169.254.169.254", family: 4 },
    ]),
    /private, reserved or invalid IP/,
  );
  await assert.rejects(
    assertPublicDnsResolution("transition.example", async () => [
      { address: "2002:7f00:1::1", family: 6 },
    ]),
    /private, reserved or invalid IP/,
  );
  await assert.rejects(
    assertPublicDnsResolution("special.example", async () => [
      { address: "192.88.99.1", family: 4 },
    ]),
    /private, reserved or invalid IP/,
  );
  await assert.rejects(
    assertPublicDnsResolution("unresolved.example", async () => { throw new Error("NXDOMAIN"); }),
    /DNS resolution failed/,
  );
  await assertPublicDnsResolution("public.example", async () => [
    { address: "93.184.216.34", family: 4 },
    { address: "2606:2800:220:1:248:1893:25c8:1946", family: 6 },
  ]);
});

test("Cloudflare Browser Run blocks private DNS answers before provider session creation", async () => {
  let providerCalled = false;
  await assert.rejects(runCloudflareBrowserRead({
    accountId: "a".repeat(32), apiToken: "x".repeat(32), url: "https://example.com",
    tenantId: "tenant-1", idempotencyKey: "private-dns",
    authorize: async () => validGrant,
    lookupImpl: async () => [{ address: "127.0.0.1", family: 4 }],
    fetchImpl: async () => { providerCalled = true; throw new Error("provider must not be called"); },
  }), /private, reserved or invalid IP/);
  assert.equal(providerCalled, false);
});

test("Cloudflare Browser Run requires authenticated tenant and idempotent task identity", async () => {
  await assert.rejects(runCloudflareBrowserRead({
    accountId: "a".repeat(32), apiToken: "x".repeat(32), url: "https://example.com",
    authorize: async () => validGrant,
  }), /tenant and idempotent task identity/);
});

test("Cloudflare Browser Run denies missing or incomplete spend reservation before network access", async () => {
  let called = false;
  const fetchImpl = async () => { called = true; throw new Error("must not be called"); };
  await assert.rejects(runCloudflareBrowserRead({
    accountId: "a".repeat(32), apiToken: "x".repeat(32), url: "https://example.com", fetchImpl,
  }), /authorization gate is required/);
  for (const grant of [
    { allowed: false }, { ...validGrant, reservationId: "" },
    { ...validGrant, maxBrowserMs: 0 }, { ...validGrant, approvalId: "" },
  ]) {
    await assert.rejects(runCloudflareBrowserRead({
      accountId: "a".repeat(32), apiToken: "x".repeat(32), url: "https://example.com",
      tenantId: "tenant-1", idempotencyKey: "task-denied", authorize: async () => grant,
      lookupImpl: async () => [{ address: "93.184.216.34", family: 4 }], fetchImpl,
    }), /denied/);
  }
  assert.equal(called, false);
});

test("Cloudflare Browser Run applies the reserved time cap, reads result and closes session", async () => {
  const requests = [];
  const result = await runCloudflareBrowserRead({
    accountId: "a".repeat(32), apiToken: "x".repeat(32), url: "https://example.com",
    tenantId: "tenant-1", idempotencyKey: "task-1",
    authorize: async (intent) => {
      assert.equal(intent.provider, "cloudflare-browser-run");
      assert.equal(intent.operation, "read");
      return validGrant;
    },
    lookupImpl: async () => [{ address: "93.184.216.34", family: 4 }],
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      if (options.method === "POST" && url.includes("/devtools/browser?")) {
        const body = JSON.parse(options.body);
        assert.deepEqual(body.guardrails.allowedDomains, ["example.com"]);
        assert.match(url, /keep_alive=12000$/);
        return new Response(JSON.stringify({ success: true, sessionId: "12345678-1234-1234-1234-123456789abc" }), { status: 200 });
      }
      if (options.method === "POST" && url.includes("/script/")) {
        const body = JSON.parse(options.body);
        assert.equal(body.library, "playwright");
        assert.equal(body.timeout, 12000);
        assert.match(body.code, /page\.route/);
        assert.match(body.code, /requestHost !== approvedHost/);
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
  assert.equal(result.reservationId, "reservation-test-1");
  assert.equal(result.browserTimeMs, 1250);
  assert.equal(requests.length, 3);
  assert.equal(requests[2].options.method, "DELETE");
});

test("Cloudflare Browser Run rejects a final URL outside the approved hostname and closes session", async () => {
  let closed = false;
  await assert.rejects(runCloudflareBrowserRead({
    accountId: "a".repeat(32), apiToken: "x".repeat(32), url: "https://example.com",
    tenantId: "tenant-1", idempotencyKey: "task-redirect",
    authorize: async () => validGrant,
    lookupImpl: async () => [{ address: "93.184.216.34", family: 4 }],
    fetchImpl: async (url, options) => {
      if (url.includes("/devtools/browser?")) return new Response(JSON.stringify({ success: true, sessionId: "12345678-1234-1234-1234-123456789abc" }), { status: 200 });
      if (url.includes("/script/")) return new Response(JSON.stringify({ success: true, result: { url: "https://evil.com/" } }), { status: 200 });
      if (options.method === "DELETE") { closed = true; return new Response(null, { status: 200 }); }
      throw new Error("Unexpected request");
    },
  }), /escaped the approved hostname/);
  assert.equal(closed, true);
});
