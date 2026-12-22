import test from "node:test";
import assert from "node:assert/strict";
import { handleEgressRequest } from "../src/index.js";

const env = {
  ORION_EGRESS_TOKEN: "test-secret",
  ORION_EGRESS_ALLOWED_HOSTS: "example.com,docs.example.org",
  ORION_EGRESS_PROVIDER_EGRESS_POLICY_VERIFIED: "true",
};

const req = (url, token = "test-secret", extra = {}) => new Request("https://worker.test/fetch", {
  method: "POST",
  headers: {
    authorization: `Bearer ${token}`,
    "content-type": "application/json",
    ...extra.headers,
  },
  body: extra.body ?? JSON.stringify({ url }),
});

test("denies unauthenticated requests and empty allowlists before outbound fetch", async () => {
  let calls = 0;
  const fetcher = async () => { calls++; throw new Error("unexpected"); };
  assert.equal((await handleEgressRequest(req("https://example.com", "bad"), env, fetcher)).status, 401);
  assert.equal((await handleEgressRequest(req("https://example.com"), { ...env, ORION_EGRESS_ALLOWED_HOSTS: "" }, fetcher)).status, 503);
  assert.equal(calls, 0);
});

test("fails closed when provider verification is absent or false", async () => {
  let calls = 0;
  const fetcher = async () => { calls++; throw new Error("unexpected"); };
  for (const flag of [undefined, "false", "TRUE"]) {
    const currentEnv = { ...env };
    if (flag === undefined) delete currentEnv.ORION_EGRESS_PROVIDER_EGRESS_POLICY_VERIFIED;
    else currentEnv.ORION_EGRESS_PROVIDER_EGRESS_POLICY_VERIFIED = flag;
    const response = await handleEgressRequest(req("https://example.com"), currentEnv, fetcher);
    assert.equal(response.status, 503);
  }
  assert.equal(calls, 0);
});

test("denies unsupported content types and malformed/non-object JSON", async () => {
  let calls = 0;
  const fetcher = async () => { calls++; throw new Error("unexpected"); };
  assert.equal((await handleEgressRequest(req("", "test-secret", {
    headers: { "content-type": "text/plain" }, body: "hello",
  }), env, fetcher)).status, 415);
  assert.equal((await handleEgressRequest(req("", "test-secret", { body: "{" }), env, fetcher)).status, 400);
  assert.equal((await handleEgressRequest(req("", "test-secret", { body: "[]" }), env, fetcher)).status, 400);
  assert.equal(calls, 0);
});

test("rejects oversized request bodies before outbound fetch", async () => {
  let calls = 0;
  const body = JSON.stringify({ url: "https://example.com", padding: "x".repeat(20 * 1024) });
  const response = await handleEgressRequest(req("", "test-secret", { body }), env, async () => {
    calls++;
    throw new Error("unexpected");
  });
  assert.equal(response.status, 413);
  assert.equal(calls, 0);
});

test("denies unapproved hosts, IP literals, local hosts and non-HTTPS URLs", async () => {
  let calls = 0;
  const fetcher = async () => { calls++; throw new Error("unexpected"); };
  for (const url of [
    "https://evil.example",
    "http://example.com",
    "https://127.0.0.1",
    "https://2130706433",
    "https://0x7f000001",
    "https://[::1]",
    "https://[fd00::1]",
    "https://localhost",
    "https://metadata.google.internal",
    "https://foo.internal",
    "https://example.com:8443",
  ]) {
    assert.equal((await handleEgressRequest(req(url), env, fetcher)).status, 403, url);
  }
  assert.equal(calls, 0);
});

test("fetches only allowlisted HTTPS host and disables redirects", async () => {
  let calledUrl = "";
  let calledOptions;
  const response = await handleEgressRequest(req("https://example.com/docs#fragment"), env, async (url, options) => {
    calledUrl = url;
    calledOptions = options;
    return new Response("safe page", { status: 200, headers: { "content-type": "text/plain" } });
  });
  assert.equal(response.status, 200);
  assert.equal(calledUrl, "https://example.com/docs");
  assert.equal(calledOptions.redirect, "manual");
  assert.equal((await response.json()).body, "safe page");
});

test("rejects redirects instead of following to an unvalidated destination", async () => {
  const response = await handleEgressRequest(req("https://example.com"), env, async () =>
    new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data" } }));
  assert.equal(response.status, 403);
});

test("bounds upstream response size", async () => {
  const response = await handleEgressRequest(req("https://example.com"), env, async () =>
    new Response("x".repeat(70 * 1024), { status: 200 }));
  assert.equal(response.status, 502);
});

test("normalizes allowlist entries and strips URL fragments", async () => {
  let calledUrl = "";
  const response = await handleEgressRequest(req("https://docs.example.org/path#secret"), {
    ...env,
    ORION_EGRESS_ALLOWED_HOSTS: " DOCS.EXAMPLE.ORG. ",
  }, async (url) => {
    calledUrl = url;
    return new Response("ok");
  });
  assert.equal(response.status, 200);
  assert.equal(calledUrl, "https://docs.example.org/path");
});
