import test from "node:test";
import assert from "node:assert/strict";
import { chunkKnowledgeText, createPostgresKnowledgeStore } from "../lib/dharm-knowledge-store.mjs";

const identity = {
  userId: "00000000-0000-4000-8000-000000000011",
  tenantId: "dharm-test",
};

test("chunks text within configured bounds and preserves source text", () => {
  const source = ("A paragraph with useful policy details.\n\n").repeat(500);
  const chunks = chunkKnowledgeText(source, 1000);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every(chunk => chunk.length <= 1000));
  assert.ok(chunks.join(" ").includes("useful policy details"));
});

test("rejects empty, oversized and invalid chunk configuration", () => {
  assert.throws(() => chunkKnowledgeText("  "), /empty/);
  assert.throws(() => chunkKnowledgeText("x".repeat(250001)), /250,000/);
  assert.throws(() => chunkKnowledgeText("valid text", 100), /between 500 and 6000/);
});

test("knowledge store requires a trusted database pool", () => {
  assert.throws(() => createPostgresKnowledgeStore({}), /Trusted PostgreSQL pool/);
});

test("ingestion uses a transaction and sets verified user and tenant context", async () => {
  const calls = [];
  const client = {
    async query(sql, values = []) {
      calls.push({ sql, values });
      if (sql.includes("INSERT INTO dharm_knowledge_documents")) {
        return { rows: [{ id: "00000000-0000-4000-8000-000000000099", title: "Policy", sourceName: "policy.txt", contentSha256: "a".repeat(64) }] };
      }
      return { rows: [] };
    },
    release() {},
  };
  const store = createPostgresKnowledgeStore({ pool: { async connect() { return client; } } });
  const result = await store.ingestText(identity, {
    title: "Policy", sourceName: "policy.txt", content: "Leave policy: 30 days paid leave.",
  });
  assert.equal(result.chunkCount, 1);
  assert.ok(calls.some(call => call.sql.includes("set_config('orion.user_id'")));
  assert.ok(calls.some(call => call.sql.includes("set_config('orion.tenant_id'")));
  assert.ok(calls.some(call => call.sql === "COMMIT"));
});

test("search is tenant-scoped, parameterized and bounded", async () => {
  const calls = [];
  const client = {
    async query(sql, values = []) {
      calls.push({ sql, values });
      if (sql.includes("SELECT c.document_id")) return { rows: [{ title: "Policy", content: "30 days paid leave." }] };
      return { rows: [] };
    },
    release() {},
  };
  const store = createPostgresKnowledgeStore({ pool: { async connect() { return client; } } });
  const rows = await store.search(identity, "paid leave", 100);
  assert.equal(rows.length, 1);
  const search = calls.find(call => call.sql.includes("SELECT c.document_id"));
  assert.match(search.sql, /c\.tenant_id=\$1/);
  assert.equal(search.values[1], 10);
  assert.equal(search.values[2], "paid leave");
});

test("rejects invalid identity before opening a database connection", async () => {
  let connected = false;
  const store = createPostgresKnowledgeStore({ pool: { async connect() { connected = true; return {}; } } });
  await assert.rejects(() => store.search({ userId: "x", tenantId: "bad" }, "policy"), /Verified DHARM/);
  assert.equal(connected, false);
});
