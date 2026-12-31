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
    sourceBlobPath: "dharm-ai/knowledge/dharm-test/source.txt", sourceBlobSize: 123,
  });
  assert.equal(result.chunkCount, 1);
  assert.ok(calls.some(call => call.sql.includes("set_config('orion.user_id'")));
  assert.ok(calls.some(call => call.sql.includes("set_config('orion.tenant_id'")));
  assert.ok(calls.some(call => call.sql === "COMMIT"));
  const insert = calls.find(call => call.sql.includes("INSERT INTO dharm_knowledge_documents"));
  assert.equal(insert.values[4], "dharm-ai/knowledge/dharm-test/source.txt");
  assert.equal(insert.values[5], 123);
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

test("lists documents using the active tenant context", async () => {
  const calls = [];
  const client = {
    async query(sql, values = []) {
      calls.push({ sql, values });
      if (sql.includes("FROM dharm_knowledge_documents")) return { rows: [{ id: "doc-1", title: "Policy" }] };
      return { rows: [] };
    },
    release() {},
  };
  const store = createPostgresKnowledgeStore({ pool: { async connect() { return client; } } });
  const rows = await store.listDocuments(identity, 500);
  assert.equal(rows.length, 1);
  const list = calls.find(call => call.sql.includes("FROM dharm_knowledge_documents"));
  assert.match(list.sql, /tenant_id=\$1/);
  assert.equal(list.values[1], 100);
});

test("soft-deletes a document within the verified tenant only", async () => {
  const calls = [];
  const client = {
    async query(sql, values = []) {
      calls.push({ sql, values });
      if (sql.includes("UPDATE dharm_knowledge_documents")) {
        return { rowCount: 1, rows: [{ id: values[0] }] };
      }
      return { rows: [] };
    },
    release() {},
  };
  const store = createPostgresKnowledgeStore({ pool: { async connect() { return client; } } });
  const id = "00000000-0000-4000-8000-000000000099";
  const result = await store.deleteDocument(identity, id);
  assert.equal(result.deleted, true);
  const update = calls.find(call => call.sql.includes("UPDATE dharm_knowledge_documents"));
  assert.match(update.sql, /tenant_id=\$2/);
  assert.match(update.sql, /status='deleted'/);
  assert.equal(update.values[1], identity.tenantId);
});

test("rejects invalid document identifiers before database access", async () => {
  let connected = false;
  const store = createPostgresKnowledgeStore({ pool: { async connect() { connected = true; return {}; } } });
  await assert.rejects(() => store.deleteDocument(identity, "not-a-uuid"), /valid document ID/);
  assert.equal(connected, false);
});

test("validates private blob path and byte-size metadata before DB access", async () => {
  let connected = false;
  const store = createPostgresKnowledgeStore({ pool: { async connect() { connected = true; return {}; } } });
  await assert.rejects(() => store.ingestText(identity, {
    title: "Policy", sourceName: "policy.txt", content: "policy",
    sourceBlobPath: "../outside", sourceBlobSize: 10,
  }), /Invalid private source file reference/);
  await assert.rejects(() => store.ingestText(identity, {
    title: "Policy", sourceName: "policy.txt", content: "policy",
    sourceBlobPath: "dharm-ai/knowledge/dharm-test/file", sourceBlobSize: 12 * 1024 * 1024 + 1,
  }), /Source file size/);
  assert.equal(connected, false);
});

test("downloads require an active, tenant-scoped, non-deleted document", async () => {
  const calls = [];
  const client = {
    async query(sql, values = []) {
      calls.push({ sql, values });
      if (sql.includes("source_blob_path AS")) return { rows: [{ blobPath: "private/a.txt", sourceName: "a.txt", mimeType: "text/plain", status: "ready" }] };
      return { rows: [] };
    },
    release() {},
  };
  const store = createPostgresKnowledgeStore({ pool: { async connect() { return client; } } });
  const result = await store.getDocumentDownload(identity, "00000000-0000-4000-8000-000000000099");
  assert.equal(result.blobPath, "private/a.txt");
  const query = calls.find(call => call.sql.includes("source_blob_path AS"));
  assert.match(query.sql, /tenant_id=\$2/);
  assert.match(query.sql, /deleted_at IS NULL/);
});
