import test from "node:test";
import assert from "node:assert/strict";
import {
  createDharmIntelligenceContext,
  isDharmIntelligenceContext,
} from "../lib/dharm-intelligence-context.mjs";

const identity = {
  ok: true,
  userId: "user-123",
  tenantId: "tenant_123",
  role: "owner",
};

test("creates a canonical context from trusted server identity", () => {
  const context = createDharmIntelligenceContext({
    identity,
    taskMode: "AGENT",
    requestIdFactory: () => "request_1234567890",
  });
  assert.equal(context.ok, true);
  assert.equal(context.principal.userId, "user-123");
  assert.equal(context.principal.tenantId, "tenant_123");
  assert.equal(context.taskMode, "agent");
  assert.equal(isDharmIntelligenceContext(context), true);
});

test("denies missing or untrusted identity", () => {
  assert.deepEqual(createDharmIntelligenceContext({}), {
    ok: false,
    reason: "trusted_tenant_identity_required",
  });
  assert.equal(createDharmIntelligenceContext({
    identity: { ...identity, ok: false },
    requestIdFactory: () => "request_1234567890",
  }).ok, false);
});

test("rejects unsupported task modes", () => {
  const result = createDharmIntelligenceContext({
    identity,
    taskMode: "root",
    requestIdFactory: () => "request_1234567890",
  });
  assert.deepEqual(result, { ok: false, reason: "unsupported_task_mode" });
});

test("rejects malformed tenant and request identifiers", () => {
  assert.equal(createDharmIntelligenceContext({
    identity: { ...identity, tenantId: "../other-tenant" },
    requestIdFactory: () => "request_1234567890",
  }).ok, false);
  assert.equal(createDharmIntelligenceContext({
    identity,
    requestIdFactory: () => "short",
  }).ok, false);
});

test("context and principal are immutable", () => {
  const context = createDharmIntelligenceContext({
    identity,
    requestIdFactory: () => "request_1234567890",
  });
  assert.equal(Object.isFrozen(context), true);
  assert.equal(Object.isFrozen(context.principal), true);
});

test("recognizes only valid canonical contexts", () => {
  assert.equal(isDharmIntelligenceContext(null), false);
  assert.equal(isDharmIntelligenceContext({ ok: true }), false);
});

test("normalizes trusted principal text and defaults an invalid role", () => {
  const context = createDharmIntelligenceContext({
    identity: { ...identity, userId: " user-123 ", role: "  " },
    requestIdFactory: () => "request_1234567890",
  });
  assert.equal(context.ok, true);
  assert.equal(context.principal.userId, "user-123");
  assert.equal(context.principal.role, "member");
});

test("rejects control characters and oversized user identifiers", () => {
  for (const userId of ["user\\u0000id", "u".repeat(257), "   "]) {
    assert.equal(createDharmIntelligenceContext({
      identity: { ...identity, userId },
      requestIdFactory: () => "request_1234567890",
    }).ok, false);
  }
});

test("handles request ID factory failures without throwing", () => {
  assert.deepEqual(createDharmIntelligenceContext({
    identity,
    requestIdFactory: () => { throw new Error("entropy unavailable"); },
  }), { ok: false, reason: "request_id_generation_failed" });
});

test("rejects forged contexts with malformed principal or request ID", () => {
  const valid = createDharmIntelligenceContext({
    identity,
    requestIdFactory: () => "request_1234567890",
  });
  assert.equal(isDharmIntelligenceContext(valid), true);
  assert.equal(isDharmIntelligenceContext({
    ...valid,
    requestId: "bad",
  }), false);
  assert.equal(isDharmIntelligenceContext({
    ...valid,
    principal: { ...valid.principal, userId: "bad\\u0000id" },
  }), false);
  assert.equal(isDharmIntelligenceContext({
    ...valid,
    principal: { ...valid.principal, tenantId: "../escape" },
  }), false);
});
