import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const migration = await readFile(new URL("../db/migrations/004_dharm_knowledge_foundation.sql", import.meta.url), "utf8");

test("DHARM knowledge storage is additive and tenant/product scoped", () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS dharm_knowledge_documents/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS dharm_knowledge_chunks/);
  assert.match(migration, /product_id text NOT NULL DEFAULT 'dharm-ai'/);
  assert.match(migration, /source_blob_path text/);
  assert.match(migration, /source_blob_size bigint/);
  assert.match(migration, /FOREIGN KEY \(document_id, tenant_id, product_id\)/);
});

test("knowledge documents and chunks enforce RLS and fail closed without context", () => {
  for (const table of ["dharm_knowledge_documents", "dharm_knowledge_chunks"]) {
    assert.match(migration, new RegExp("ALTER TABLE " + table + " ENABLE ROW LEVEL SECURITY"));
    assert.match(migration, new RegExp("ALTER TABLE " + table + " FORCE ROW LEVEL SECURITY"));
    assert.match(migration, new RegExp("CREATE POLICY dharm_knowledge_" + (table.endsWith("documents") ? "documents" : "chunks") + "_tenant_scope"));
  }
  assert.match(migration, /current_setting\('orion\.tenant_id', true\)/);
  assert.match(migration, /current_setting\('orion\.user_id', true\)/);
  assert.match(migration, /m\.active = true AND m\.revoked_at IS NULL/);
});

test("knowledge search has bounded metadata and indexed full-text content", () => {
  assert.match(migration, /content_tsv tsvector GENERATED ALWAYS/);
  assert.match(migration, /USING gin \(content_tsv\)/);
  assert.match(migration, /length\(trim\(content\)\) BETWEEN 1 AND 12000/);
  assert.match(migration, /pg_column_size\(metadata\) <= 8192/);
});

test("migration never enables cross-product sharing or destructive cleanup", () => {
  assert.doesNotMatch(migration, /DROP TABLE|TRUNCATE|DELETE FROM/i);
  assert.match(migration, /CHECK \(product_id = 'dharm-ai'\)/);
});
