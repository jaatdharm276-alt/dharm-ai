import test from "node:test";
import assert from "node:assert/strict";
import { createTenantIdentityResolver } from "../lib/orion-tenant-identity.mjs";

test("tenant resolver fails closed without real auth and membership adapters", async () => {
  const resolve = createTenantIdentityResolver({});
  assert.deepEqual(await resolve(new Request("https://orion.example")), {
    ok: false, reason: "tenant_identity_dependencies_missing",
  });
});
test("tenant identity comes only from authenticated principal and active DB membership", async () => {
  const resolve = createTenantIdentityResolver({
    resolveAuthenticatedUser: async () => ({ authenticated: true, subject: "auth-user-17" }),
    loadActiveMembership: async subject => {
      assert.equal(subject, "auth-user-17");
      return { active: true, tenantId: "tenant_alpha", role: "owner" };
    },
  });
  assert.deepEqual(await resolve(new Request("https://orion.example/?tenantId=attacker")), {
    ok: true, userId: "auth-user-17", tenantId: "tenant_alpha", role: "owner",
  });
});
test("tenant resolver rejects anonymous, revoked and malformed memberships", async () => {
  const cases = [
    { user: null, membership: null, reason: "authentication_required" },
    { user: { authenticated: false, subject: "u1" }, membership: null, reason: "authentication_required" },
    { user: { authenticated: true, subject: "u1" }, membership: { active: false, tenantId: "tenant1" }, reason: "active_tenant_membership_required" },
    { user: { authenticated: true, subject: "u1" }, membership: { active: true, tenantId: "../other" }, reason: "active_tenant_membership_required" },
  ];
  for (const item of cases) {
    const resolve = createTenantIdentityResolver({
      resolveAuthenticatedUser: async () => item.user,
      loadActiveMembership: async () => item.membership,
    });
    assert.equal((await resolve(new Request("https://orion.example"))).reason, item.reason);
  }
});
test("tenant resolver denies when membership storage is unavailable", async () => {
  const resolve = createTenantIdentityResolver({
    resolveAuthenticatedUser: async () => ({ authenticated: true, subject: "u1" }),
    loadActiveMembership: async () => { throw new Error("database offline"); },
  });
  assert.equal((await resolve(new Request("https://orion.example"))).reason, "tenant_membership_unavailable");
});
