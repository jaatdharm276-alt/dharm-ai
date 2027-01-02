import test from "node:test";
import assert from "node:assert/strict";
import { resolveDharmRequestContext } from "../lib/dharm-request-context.mjs";

const identity = Object.freeze({
  ok: true,
  userId: "user-123",
  tenantId: "tenant_123",
  role: "owner",
});

test("resolves authenticated identity into one canonical request context", async () => {
  const request = new Request("https://example.test/api/dharm/chat");
  const result = await resolveDharmRequestContext(request, "chat", {
    resolveIdentity: async received => {
      assert.equal(received, request);
      return identity;
    },
    requestIdFactory: () => "request_1234567890",
  });
  assert.equal(result.ok, true);
  assert.equal(result.identity, identity);
  assert.equal(result.context.principal.tenantId, "tenant_123");
  assert.equal(result.context.taskMode, "chat");
});

test("denies tenant context when authentication or membership is absent", async () => {
  const result = await resolveDharmRequestContext(
    new Request("https://example.test"),
    "agent",
    { resolveIdentity: async () => ({ ok: false, reason: "authentication_required" }) },
  );
  assert.equal(result.ok, false);
  assert.equal(result.reason, "authentication_required");
  assert.equal(result.identity, null);
});

test("fails closed when identity resolution throws", async () => {
  const result = await resolveDharmRequestContext(
    new Request("https://example.test"),
    "chat",
    { resolveIdentity: async () => { throw new Error("database offline"); } },
  );
  assert.deepEqual(
    { ok: result.ok, reason: result.reason, identity: result.identity },
    { ok: false, reason: "tenant_identity_unavailable", identity: null },
  );
});

test("does not accept an invalid tenant identity", async () => {
  const result = await resolveDharmRequestContext(
    new Request("https://example.test"),
    "chat",
    { resolveIdentity: async () => ({ ...identity, tenantId: "../other", ok: true }) },
  );
  assert.equal(result.ok, false);
  assert.equal(result.reason, "trusted_tenant_identity_required");
  assert.equal(result.identity, null);
});
