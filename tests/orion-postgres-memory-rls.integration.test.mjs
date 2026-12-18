import test from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { createPostgresMemoryStore } from "../lib/orion-postgres-memory-store.mjs";

const runtimeUrl = process.env.ORION_TEST_DATABASE_URL;
const adminUrl = process.env.DATABASE_URL;

test("PostgreSQL enforces account and tenant isolation for the non-owner runtime role", {
  skip: !runtimeUrl || !adminUrl ? "Disposable PostgreSQL runtime credentials are not configured." : false,
}, async t => {
  const admin = new Pool({ connectionString: adminUrl, max: 1 });
  const runtime = new Pool({ connectionString: runtimeUrl, max: 2 });
  const store = createPostgresMemoryStore({ pool: runtime });
  const suffix = Date.now().toString(36);
  const a = {
    userId: "10000000-0000-4000-8000-000000000001",
    tenantId: "rls_user_a_" + suffix,
  };
  const b = {
    userId: "20000000-0000-4000-8000-000000000002",
    tenantId: "rls_user_b_" + suffix,
  };

  try {
    for (const [identity, subject] of [[a, "rls-a-" + suffix], [b, "rls-b-" + suffix]]) {
      await admin.query(
        "INSERT INTO orion_users (id, auth_provider, provider_subject) VALUES ($1::uuid, 'test', $2) ON CONFLICT (id) DO NOTHING",
        [identity.userId, subject],
      );
      await admin.query(
        "INSERT INTO orion_tenants (id, display_name) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING",
        [identity.tenantId, "RLS integration " + subject],
      );
    }

    await store.setSyncAndReplace(a, {
      enabled: true,
      memories: [{ text: "Account A private memory", category: "project", pinned: true }],
    });
    await store.setSyncAndReplace(b, {
      enabled: true,
      memories: [{ text: "Account B private memory", category: "project", pinned: true }],
    });

    assert.deepEqual((await store.listMemories(a)).map(item => item.text), ["Account A private memory"]);
    assert.deepEqual((await store.listMemories(b)).map(item => item.text), ["Account B private memory"]);

    // A valid but mismatched user/tenant pair must not read either account.
    const mismatched = { userId: a.userId, tenantId: b.tenantId };
    assert.deepEqual(await store.listMemories(mismatched), []);

    await store.setSyncAndReplace(a, { enabled: false });
    assert.deepEqual(await store.listMemories(a), []);
    assert.deepEqual((await store.listMemories(b)).map(item => item.text), ["Account B private memory"]);
    assert.equal((await store.getSyncState(a)).enabled, false);
    assert.equal((await store.getSyncState(b)).enabled, true);
  } finally {
    // Test cleanup uses the disposable CI admin connection, never the app role.
    await admin.query("DELETE FROM orion_memory_sync_preferences WHERE tenant_id = ANY($1::text[])", [[a.tenantId, b.tenantId]]);
    await admin.query("DELETE FROM orion_user_memories WHERE tenant_id = ANY($1::text[])", [[a.tenantId, b.tenantId]]);
    await admin.query("DELETE FROM orion_tenant_memberships WHERE tenant_id = ANY($1::text[])", [[a.tenantId, b.tenantId]]);
    await admin.query("DELETE FROM orion_tenants WHERE id = ANY($1::text[])", [[a.tenantId, b.tenantId]]);
    await admin.query("DELETE FROM orion_users WHERE id = ANY($1::uuid[])", [[a.userId, b.userId]]);
    await runtime.end();
    await admin.end();
  }
});
