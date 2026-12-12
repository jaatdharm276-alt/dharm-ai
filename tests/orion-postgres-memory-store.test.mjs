import test from "node:test";
import assert from "node:assert/strict";
import { createPostgresMemoryStore } from "../lib/orion-postgres-memory-store.mjs";

function fakePool(handler) {
  const calls = [];
  const client = {
    async query(sql, values = []) {
      calls.push({ sql, values });
      return handler(sql, values);
    },
    release() { calls.push({ sql: "RELEASE" }); },
  };
  return { pool: { connect: async () => client }, calls };
}
const identity = { userId: "00000000-0000-0000-0000-000000000011", tenantId: "usr_00000000000000000000000000000011" };

test("memory reads bind verified user and tenant and remain disabled until consent", async () => {
  const { pool, calls } = fakePool(async sql => {
    if (sql.includes("SELECT enabled FROM orion_memory_sync_preferences")) return { rows: [{ enabled: false }] };
    return { rows: [] };
  });
  const store = createPostgresMemoryStore({ pool });
  assert.deepEqual(await store.listMemories(identity), []);
  assert.ok(calls.some(call => call.sql.includes("set_config('orion.user_id'")));
  assert.ok(calls.some(call => call.sql.includes("set_config('orion.tenant_id'")));
  assert.ok(!calls.some(call => call.sql.includes("FROM orion_user_memories")));
});

test("explicit consent enables sync and replaces memory atomically", async () => {
  const { pool, calls } = fakePool(async sql => {
    if (sql.includes("SELECT id::text AS id, content AS text")) return { rows: [{ id: "00000000-0000-4000-8000-000000000001", text: "Hindi replies", pinned: true }] };
    return { rows: [], rowCount: 1 };
  });
  const store = createPostgresMemoryStore({ pool });
  const result = await store.setSyncAndReplace(identity, { enabled: true, memories: [{ id: "00000000-0000-4000-8000-000000000001", text: "Hindi replies", pinned: true }] });
  assert.equal(result.enabled, true);
  assert.equal(result.memories[0].text, "Hindi replies");
  assert.ok(calls.some(call => call.sql.includes("INSERT INTO orion_memory_sync_preferences")));
  assert.ok(calls.some(call => call.sql.includes("DELETE FROM orion_user_memories")));
  assert.ok(calls.some(call => call.sql.includes("INSERT INTO orion_user_memories")));
  assert.equal(calls[0].sql, "BEGIN");
  assert.equal(calls.at(-2).sql, "COMMIT");
});

test("turning sync off revokes consent and deletes cloud copies in one transaction", async () => {
  const { pool, calls } = fakePool(async () => ({ rows: [], rowCount: 1 }));
  const store = createPostgresMemoryStore({ pool });
  const result = await store.setSyncAndReplace(identity, { enabled: false });
  assert.equal(result.enabled, false);
  assert.ok(calls.some(call => call.sql.includes("SET enabled=false")));
  assert.ok(calls.some(call => call.sql.includes("DELETE FROM orion_user_memories")));
  const deleteIndex = calls.findIndex(call => call.sql.includes("DELETE FROM orion_user_memories"));
  const revokeIndex = calls.findIndex(call => call.sql.includes("SET enabled=false"));
  assert.ok(deleteIndex >= 0 && deleteIndex < revokeIndex, "delete cloud rows before revoking RLS consent");
  assert.equal(calls.at(-2).sql, "COMMIT");
});

test("invalid tenant identity is rejected before acquiring a database client", async () => {
  const { pool } = fakePool(async () => { throw new Error("must not execute"); });
  const store = createPostgresMemoryStore({ pool });
  await assert.rejects(() => store.listMemories({ userId: identity.userId, tenantId: "bad!" }), /verified ORION user and tenant identity/);
});
