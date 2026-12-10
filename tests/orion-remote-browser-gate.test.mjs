import test from "node:test";
import assert from "node:assert/strict";
import { createRemoteBrowserRequestGate } from "../lib/orion-remote-browser-gate.mjs";

const identity = async () => ({ ok: true, userId: "user-1", tenantId: "tenant-1", role: "member" });
const ownerControl = { getStatus: async () => ({ ok: true, policy: {
  enabled: true, killSwitch: false, provider: "cloudflare-browser-run", maxBrowserMs: 10000,
}}) };
const spend = async () => ({ allowed: true, approvalId: "approval-1", reservationId: "reservation-1", maxBrowserMs: 15000 });
const intent = { operation: "read", idempotencyKey: "task-1" };

test("remote browser gate composes tenant, owner and spend approval", async () => {
  const gate = createRemoteBrowserRequestGate({ resolveTenantIdentity: identity, ownerControl, authorizeSpend: spend });
  assert.deepEqual(await gate(new Request("https://orion.test"), intent), {
    allowed: true, userId: "user-1", tenantId: "tenant-1", role: "member",
    approvalId: "approval-1", reservationId: "reservation-1", maxBrowserMs: 10000,
  });
});

test("missing production adapters fail closed", async () => {
  const gate = createRemoteBrowserRequestGate();
  assert.equal((await gate(new Request("https://orion.test"), intent)).allowed, false);
});

test("untrusted tenant ID is never used in place of resolved membership", async () => {
  let reservedTenant;
  const gate = createRemoteBrowserRequestGate({
    resolveTenantIdentity: identity, ownerControl,
    authorizeSpend: async value => { reservedTenant = value.tenantId; return spend(); },
  });
  await gate(new Request("https://orion.test"), { ...intent, tenantId: "attacker-tenant" });
  assert.equal(reservedTenant, "tenant-1");
});

test("inactive owner policy and emergency kill switch block spend call", async () => {
  let called = false;
  const gate = createRemoteBrowserRequestGate({
    resolveTenantIdentity: identity,
    ownerControl: { getStatus: async () => ({ ok: true, policy: {
      enabled: false, killSwitch: true, provider: "cloudflare-browser-run", maxBrowserMs: 10000,
    }}) },
    authorizeSpend: async () => { called = true; return spend(); },
  });
  assert.equal((await gate(new Request("https://orion.test"), intent)).allowed, false);
  assert.equal(called, false);
});

test("missing reservation cannot authorize a browser", async () => {
  const gate = createRemoteBrowserRequestGate({
    resolveTenantIdentity: identity, ownerControl,
    authorizeSpend: async () => ({ allowed: true, approvalId: "approval-1", maxBrowserMs: 10000 }),
  });
  assert.equal((await gate(new Request("https://orion.test"), intent)).allowed, false);
});

test("invalid task intent is rejected before spend reservation", async () => {
  let called = false;
  const gate = createRemoteBrowserRequestGate({
    resolveTenantIdentity: identity, ownerControl,
    authorizeSpend: async () => { called = true; return spend(); },
  });
  assert.equal((await gate(new Request("https://orion.test"), {})).allowed, false);
  assert.equal(called, false);
});
