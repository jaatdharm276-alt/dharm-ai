import test from "node:test";
import assert from "node:assert/strict";
import { createPostgresRemoteBrowserStore } from "../lib/orion-postgres-remote-browser-store.mjs";

test("PostgreSQL adapter requires an explicit trusted pool", () => {
  assert.throws(() => createPostgresRemoteBrowserStore(), /trusted PostgreSQL pool/);
});

test("tenant transaction sets verified user and tenant context inside BEGIN/COMMIT", async () => {
  const calls = [];
  const client = {
    query: async (sql, values=[]) => { calls.push({sql,values}); return { rows: [], rowCount: 0 }; },
    release: () => calls.push({sql:"RELEASE"}),
  };
  const pool = { connect: async () => client, query: async () => ({rows:[]}) };
  const store = createPostgresRemoteBrowserStore({pool});
  await store.tenantTransaction({userId:"00000000-0000-0000-0000-000000000001",tenantId:"tenant_1"}, async c => {
    calls.push({sql:"WORK"});
    return "ok";
  });
  assert.deepEqual(calls.map(x=>x.sql), [
    "BEGIN",
    "SELECT set_config('orion.user_id', $1, true)",
    "SELECT set_config('orion.tenant_id', $1, true)",
    "WORK",
    "COMMIT",
    "RELEASE",
  ]);
  assert.equal(calls[1].values[0], "00000000-0000-0000-0000-000000000001");
  assert.equal(calls[2].values[0], "tenant_1");
});

test("tenant transaction rolls back on failure and always releases client", async () => {
  const calls = [];
  const client = {
    query: async sql => { calls.push(sql); },
    release: () => calls.push("RELEASE"),
  };
  const store = createPostgresRemoteBrowserStore({pool:{connect:async()=>client,query:async()=>({rows:[]})}});
  await assert.rejects(store.tenantTransaction({userId:"u",tenantId:"tenant_1"}, async()=>{throw new Error("fail")}));
  assert.ok(calls.includes("ROLLBACK"));
  assert.equal(calls.at(-1), "RELEASE");
});

test("invalid tenant context is rejected before opening a database transaction", async () => {
  let connected = false;
  const store = createPostgresRemoteBrowserStore({pool:{connect:async()=>{connected=true;throw new Error("unexpected")},query:async()=>({rows:[]})}});
  await assert.rejects(store.tenantTransaction({userId:"u",tenantId:"../tenant"}, async()=>{}), /Invalid tenantId/);
  assert.equal(connected, false);
});
