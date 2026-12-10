import test from "node:test";
import assert from "node:assert/strict";
import { createPostgresRemoteBrowserStore } from "../lib/orion-postgres-remote-browser-store.mjs";

function fakePool(handler) {
  const calls = [];
  const client = {
    async query(sql, values = []) { calls.push({ sql, values }); return handler(sql, values); },
    release() { calls.push({ sql: "RELEASE" }); },
  };
  return { pool: { connect: async () => client, query: async (sql, values = []) => handler(sql, values) }, calls };
}

test("GitHub identity provisioning creates a per-user tenant and binds RLS context", async () => {
  const { pool, calls } = fakePool(async sql => {
    if (sql.includes("INSERT INTO orion_users")) return { rows: [{ id: "00000000-0000-0000-0000-000000000011" }], rowCount: 1 };
    if (sql.includes("SELECT role FROM orion_tenant_memberships")) return { rows: [{ role: "owner" }], rowCount: 1 };
    return { rows: [], rowCount: 1 };
  });
  const store = createPostgresRemoteBrowserStore({ pool });
  const identity = await store.provisionGitHubIdentity({ githubUserId: "123456", displayName: "Dharm", ownerGitHubUserId: "123456" });
  assert.equal(identity.userId, "00000000-0000-0000-0000-000000000011");
  assert.equal(identity.tenantId, "usr_00000000000000000000000000000011");
  assert.equal(identity.role, "owner");
  assert.ok(calls.some(x => x.sql.includes("set_config('orion.user_id'")));
  assert.ok(calls.some(x => x.sql.includes("set_config('orion.tenant_id'")));
  assert.ok(calls.some(x => x.sql.includes("INSERT INTO orion_tenant_memberships")));
});

test("auth session insert, lookup and revoke are transaction-scoped and parameterized", async () => {
  const { pool, calls } = fakePool(async sql => {
    if (sql.includes("INSERT INTO orion_auth_sessions")) return { rows: [{ id: "session-1" }], rowCount: 1 };
    if (sql.includes("SELECT s.user_id")) return { rows: [{ userId: "00000000-0000-0000-0000-000000000011" }], rowCount: 1 };
    if (sql.includes("SELECT user_id::text AS")) return { rows: [{ userId: "00000000-0000-0000-0000-000000000011" }], rowCount: 1 };
    if (sql.includes("UPDATE orion_auth_sessions")) return { rows: [], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  });
  const store = createPostgresRemoteBrowserStore({ pool });
  const userId = "00000000-0000-0000-0000-000000000011";
  const tokenHash = "a".repeat(64);
  const expiry = Date.now() + 60_000;
  assert.equal((await store.createAuthSession({ userId, tokenHash, expiresAt: expiry })).id, "session-1");
  assert.equal((await store.readAuthSession(tokenHash)).userId, userId);
  assert.equal(await store.revokeAuthSession(tokenHash), true);
  assert.ok(calls.some(x => x.sql.includes("set_config('orion.auth_token_hash'")));
  assert.ok(calls.some(x => x.sql.includes("set_config('orion.user_id'")));
  const lookupIndex = calls.findIndex(x => x.sql.includes("SELECT user_id::text AS"));
  const userScopeIndex = calls.findLastIndex(x => x.sql.includes("set_config('orion.user_id'"));
  const revokeIndex = calls.findIndex(x => x.sql.includes("UPDATE orion_auth_sessions"));
  assert.ok(lookupIndex >= 0 && lookupIndex < userScopeIndex && userScopeIndex < revokeIndex);
  assert.ok(calls.every(x => !x.values?.includes(undefined)));
});

test("invalid token hashes cannot read or revoke database sessions", async () => {
  const { pool } = fakePool(async () => { throw new Error("database must not be touched"); });
  const store = createPostgresRemoteBrowserStore({ pool });
  assert.equal(await store.readAuthSession("not-a-hash"), null);
  assert.equal(await store.revokeAuthSession("not-a-hash"), false);
});
