import test from "node:test";
import assert from "node:assert/strict";
import { createPostgresKnowledgeStore } from "../lib/dharm-knowledge-store.mjs";

const identity = {
  userId: "8f5a8f8c-63e5-4d8c-8e4b-0a6cb3e3e2a1",
  tenantId: "dharm-audit-test",
};

function fakePool() {
  const calls = [];
  const client = {
    async query(sql, params = []) {
      calls.push({ sql: String(sql), params });
      if (String(sql).includes("INSERT INTO orion_security_audit_events")) {
        return { rows: [{ id: "42", eventType: params[0], createdAt: "2026-12-31T00:00:00Z" }] };
      }
      return { rows: [] };
    },
    release() {},
  };
  return { calls, pool: { async connect() { return client; } } };
}

test("knowledge audit events are written with verified tenant and actor identity", async () => {
  const { calls, pool } = fakePool();
  const store = createPostgresKnowledgeStore({ pool });
  const metadata = {
    productId: "dharm-ai",
    resultCount: 2,
    retrievalModes: ["lexical", "hybrid"],
  };
  const event = await store.recordAuditEvent(identity, {
    eventType: "dharm.knowledge.retrieval",
    targetId: "knowledge-search",
    metadata,
  });

  assert.equal(event.id, "42");
  const insert = calls.find(call => call.sql.includes("INSERT INTO orion_security_audit_events"));
  assert.ok(insert);
  assert.equal(insert.params[0], "dharm.knowledge.retrieval");
  assert.equal(insert.params[1], identity.userId);
  assert.equal(insert.params[2], identity.tenantId);
  assert.equal(insert.params[3], "knowledge-search");
  assert.deepEqual(JSON.parse(insert.params[4]), metadata);
  assert.ok(calls.some(call => call.sql.includes("set_config('orion.user_id'")));
  assert.ok(calls.some(call => call.sql.includes("set_config('orion.tenant_id'")));
});

test("knowledge audit events reject unsafe or oversized metadata before database access", async () => {
  let connects = 0;
  const store = createPostgresKnowledgeStore({
    pool: { async connect() { connects++; throw new Error("should not connect"); } },
  });
  await assert.rejects(
    () => store.recordAuditEvent(identity, { eventType: "Bad Event", metadata: {} }),
    /valid audit event type/,
  );
  await assert.rejects(
    () => store.recordAuditEvent(identity, { eventType: "dharm.knowledge.retrieval", metadata: { payload: "x".repeat(9000) } }),
    /8 KB limit/,
  );
  await assert.rejects(
    () => store.recordAuditEvent(identity, { eventType: "dharm.knowledge.retrieval", metadata: [] }),
    /JSON object/,
  );
  assert.equal(connects, 0);
});
