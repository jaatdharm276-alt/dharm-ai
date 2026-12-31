import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { Pool } from "pg";

const enabled = Boolean(process.env.DATABASE_URL && process.env.ORION_TEST_DATABASE_URL);

test("PostgreSQL RLS blocks cross-tenant knowledge reads and writes", { skip: !enabled }, async () => {
  const admin = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_SSL === "require" ? { rejectUnauthorized: true } : false, max: 1 });
  const runtime = new Pool({ connectionString: process.env.ORION_TEST_DATABASE_URL, ssl: process.env.ORION_TEST_DATABASE_SSL === "require" ? { rejectUnauthorized: true } : false, max: 1 });
  const userA = randomUUID();
  const userB = randomUUID();
  const documentId = randomUUID();
  const tenantA = "dharm-test-" + randomUUID().replaceAll("-", "").slice(0, 20);
  const tenantB = "dharm-test-" + randomUUID().replaceAll("-", "").slice(0, 20);
  const suffix = randomUUID();
  try {
    await admin.query(
      "INSERT INTO orion_users (id,auth_provider,provider_subject) VALUES ($1,'phase1-ci',$2),($3,'phase1-ci',$4)",
      [userA, "phase1-a-" + suffix, userB, "phase1-b-" + suffix],
    );
    await admin.query(
      "INSERT INTO orion_tenants (id,display_name) VALUES ($1,'DHARM Phase 1 A'),($2,'DHARM Phase 1 B')",
      [tenantA, tenantB],
    );
    await admin.query(
      "INSERT INTO orion_tenant_memberships (user_id,tenant_id,role,active) VALUES ($1,$2,'owner',true),($3,$4,'owner',true)",
      [userA, tenantA, userB, tenantB],
    );

    const client = await runtime.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('orion.user_id',$1,true)", [userA]);
      await client.query("SELECT set_config('orion.tenant_id',$1,true)", [tenantA]);
      await client.query(
        `INSERT INTO dharm_knowledge_documents
         (id,tenant_id,uploaded_by,title,source_name,mime_type,content_sha256,status)
         VALUES ($1,$2,$3,'Tenant A secret','a.txt','text/plain',$4,'processing')`,
        [documentId, tenantA, userA, createHash("sha256").update(suffix).digest("hex")],
      );
      await client.query(
        "INSERT INTO dharm_knowledge_chunks (document_id,tenant_id,chunk_index,content) VALUES ($1,$2,0,'Tenant A private evidence')",
        [documentId, tenantA],
      );
      await client.query("UPDATE dharm_knowledge_documents SET status='ready' WHERE id=$1", [documentId]);
      const testVector = "[" + Array.from({ length: 1536 }, (_, index) => index === 0 ? 1 : 0).join(",") + "]";
      await client.query(
        "UPDATE dharm_knowledge_chunks SET embedding=$2::vector, embedding_model='phase2-test', embedding_updated_at=now() WHERE document_id=$1",
        [documentId, testVector],
      );

      // Commit the fixture before using the store. The store opens its own
      // pooled connection, so an uncommitted fixture would be invisible to it.
      await client.query("COMMIT");
      // Exercise the real store against PostgreSQL with embeddings unavailable:
      // lexical fallback must return the tenant's document and source attribution.
      const { createPostgresKnowledgeStore } = await import("../lib/dharm-knowledge-store.mjs");
      const knowledgeStore = createPostgresKnowledgeStore({ pool: runtime });
      const ownResults = await knowledgeStore.search(
        { userId: userA, tenantId: tenantA },
        "Tenant A private evidence",
        5,
      );
      assert.equal(ownResults.length, 1);
      assert.equal(ownResults[0].title, "Tenant A secret");
      assert.equal(ownResults[0].sourceName, "a.txt");
      assert.equal(ownResults[0].retrievalMode, "lexical");
      await client.query("BEGIN");
      await client.query("SELECT set_config('orion.user_id',$1,true)", [userA]);
      await client.query("SELECT set_config('orion.tenant_id',$1,true)", [tenantA]);
      await client.query("SAVEPOINT deny_source_mutation");
      await assert.rejects(
        () => client.query("UPDATE dharm_knowledge_chunks SET content='runtime must not rewrite source text' WHERE document_id=$1", [documentId]),
        /permission denied/,
      );
      await client.query("ROLLBACK TO SAVEPOINT deny_source_mutation");
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    const isolated = await runtime.connect();
    try {
      await isolated.query("BEGIN");
      await isolated.query("SELECT set_config('orion.user_id',$1,true)", [userB]);
      await isolated.query("SELECT set_config('orion.tenant_id',$1,true)", [tenantB]);
      const hidden = await isolated.query("SELECT id FROM dharm_knowledge_documents WHERE id=$1", [documentId]);
      const hiddenChunks = await isolated.query("SELECT id FROM dharm_knowledge_chunks WHERE document_id=$1", [documentId]);
      assert.equal(hidden.rowCount, 0);
      assert.equal(hiddenChunks.rowCount, 0);
      await isolated.query("COMMIT");
    } catch (error) {
      await isolated.query("ROLLBACK");
      throw error;
    } finally {
      isolated.release();
    }

    const denied = await runtime.connect();
    try {
      await denied.query("BEGIN");
      await denied.query("SELECT set_config('orion.user_id',$1,true)", [userA]);
      await denied.query("SELECT set_config('orion.tenant_id',$1,true)", [tenantB]);
      await assert.rejects(
        () => denied.query(
          `INSERT INTO dharm_knowledge_documents
           (tenant_id,uploaded_by,title,source_name,mime_type,content_sha256,status)
           VALUES ($1,$2,'forbidden','x.txt','text/plain',$3,'processing')`,
          [tenantB, userA, createHash("sha256").update("forbidden-" + suffix).digest("hex")],
        ),
        /row-level security policy/,
      );
      await denied.query("ROLLBACK");
    } finally {
      denied.release();
    }

    const noContext = await runtime.query("SELECT count(*)::int AS count FROM dharm_knowledge_documents");
    assert.equal(noContext.rows[0].count, 0);
  } finally {
    await admin.query("BEGIN").catch(() => {});
    await admin.query("SELECT set_config('orion.user_id',$1,true)", [userA]).catch(() => {});
    await admin.query("SELECT set_config('orion.tenant_id',$1,true)", [tenantA]).catch(() => {});
    await admin.query("DELETE FROM dharm_knowledge_documents WHERE id=$1", [documentId]).catch(() => {});
    await admin.query("COMMIT").catch(() => {});
    await admin.query("DELETE FROM orion_tenant_memberships WHERE user_id IN ($1,$2)", [userA, userB]).catch(() => {});
    await admin.query("DELETE FROM orion_tenants WHERE id IN ($1,$2)", [tenantA, tenantB]).catch(() => {});
    await admin.query("DELETE FROM orion_users WHERE id IN ($1,$2)", [userA, userB]).catch(() => {});
    await runtime.end();
    await admin.end();
  }
});
