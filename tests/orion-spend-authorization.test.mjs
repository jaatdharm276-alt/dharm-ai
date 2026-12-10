import test from "node:test";
import assert from "node:assert/strict";
import { createSpendAuthorizationGate } from "../lib/orion-spend-authorization.mjs";

const validDeps = () => ({
  loadPolicy: async () => ({ enabled: true, killSwitch: false, provider: "cloudflare-browser-run", approvalId: "owner-approval-1" }),
  verifyOwnerApproval: async ({ approvalId, provider, operation, tenantId }) => ({
    valid: true, approvalId, provider, operations: [operation], tenantId,
    expiresAt: Date.now() + 60_000, maxBrowserMs: 30_000,
  }),
  reserveUsageAtomically: async () => ({ reserved: true, reservationId: "reservation-1" }),
});

const intent = {
  provider: "cloudflare-browser-run", operation: "read",
  tenantId: "tenant-1", idempotencyKey: "task-1",
};

test("spend gate denies when durable authorization dependencies are missing", async () => {
  const authorize = createSpendAuthorizationGate({});
  assert.deepEqual(await authorize(intent), { allowed: false, reason: "authorization_dependencies_missing" });
});

test("spend gate denies when policy is disabled, unknown or kill switch is on", async () => {
  for (const policy of [
    null,
    { enabled: false, killSwitch: false, provider: intent.provider },
    { enabled: true, killSwitch: true, provider: intent.provider },
    { enabled: true, killSwitch: false, provider: "another-provider" },
  ]) {
    const authorize = createSpendAuthorizationGate({ ...validDeps(), loadPolicy: async () => policy });
    assert.equal((await authorize(intent)).allowed, false);
  }
});

test("spend gate denies invalid, expired, out-of-scope approvals and unavailable ledger", async () => {
  const invalidApprovals = [
    null,
    { valid: true, approvalId: "wrong", provider: intent.provider, operations: ["read"], expiresAt: Date.now() + 1e5, maxBrowserMs: 1000 },
    { valid: true, approvalId: "owner-approval-1", provider: intent.provider, operations: ["write"], expiresAt: Date.now() + 1e5, maxBrowserMs: 1000 },
    { valid: true, approvalId: "owner-approval-1", provider: intent.provider, operations: ["read"], expiresAt: Date.now() - 1, maxBrowserMs: 1000 },
  ];
  for (const approval of invalidApprovals) {
    const authorize = createSpendAuthorizationGate({ ...validDeps(), verifyOwnerApproval: async () => approval });
    assert.equal((await authorize(intent)).allowed, false);
  }
  const noLedger = createSpendAuthorizationGate({ ...validDeps(), reserveUsageAtomically: async () => { throw new Error("offline"); } });
  assert.equal((await noLedger(intent)).reason, "usage_ledger_unavailable");
});

test("spend gate only allows after an atomic reservation", async () => {
  const authorize = createSpendAuthorizationGate(validDeps());
  const result = await authorize(intent);
  assert.equal(result.allowed, true);
  assert.equal(result.approvalId, "owner-approval-1");
  assert.equal(result.reservationId, "reservation-1");
  assert.equal(result.maxBrowserMs, 30_000);
});
