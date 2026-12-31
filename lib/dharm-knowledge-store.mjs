import { createHash } from "node:crypto";
import { createDharmEmbeddings, getDharmEmbeddingReadiness, toPgVector } from "./dharm-embeddings.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TENANT = /^[A-Za-z0-9][A-Za-z0-9_-]{2,127}$/;
const MAX_DOCUMENT_CHARS = 250_000;
const MAX_CHUNK_CHARS = 6_000;
const MAX_CHUNKS = 80;

function assertIdentity(identity) {
  if (!identity || !UUID.test(identity.userId || "") || !TENANT.test(identity.tenantId || "")) {
    throw new TypeError("Verified DHARM user and tenant identity is required.");
  }
}
function normalizeText(value) {
  if (typeof value !== "string") throw new TypeError("Document content must be text.");
  const text = value.replace(/\r\n?/g, "\n").replace(/\u0000/g, "").trim();
  if (!text) throw new TypeError("Document content is empty.");
  if (text.length > MAX_DOCUMENT_CHARS) throw new RangeError("Document exceeds the 250,000 character limit.");
  return text;
}
export function chunkKnowledgeText(value, maxChars = MAX_CHUNK_CHARS) {
  const text = normalizeText(value);
  if (!Number.isInteger(maxChars) || maxChars < 500 || maxChars > MAX_CHUNK_CHARS) {
    throw new RangeError("Chunk size must be between 500 and 6000 characters.");
  }
  const chunks = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(start + maxChars, text.length);
    if (end < text.length) {
      const boundary = Math.max(
        text.lastIndexOf("\n\n", end),
        text.lastIndexOf(". ", end),
        text.lastIndexOf(" ", end),
      );
      if (boundary > start + Math.floor(maxChars * 0.55)) end = boundary + 1;
    }
    const content = text.slice(start, end).trim();
    if (content) chunks.push(content);
    start = end;
    while (text[start] === "\n" || text[start] === " ") start++;
    if (chunks.length > MAX_CHUNKS) throw new RangeError("Document creates too many chunks.");
  }
  return chunks;
}
export function createPostgresKnowledgeStore({ pool } = {}) {
  if (!pool || typeof pool.connect !== "function") throw new TypeError("Trusted PostgreSQL pool is required.");
  async function transaction(identity, work) {
    assertIdentity(identity);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('orion.user_id',$1,true)", [identity.userId]);
      await client.query("SELECT set_config('orion.tenant_id',$1,true)", [identity.tenantId]);
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch {}
      throw error;
    } finally {
      client.release();
    }
  }
  async function ingestText(identity, { title, sourceName, content, mimeType = "text/plain", sourceBlobPath = null, sourceBlobSize = null } = {}) {
    assertIdentity(identity);
    const safeText = normalizeText(content);
    const safeTitle = String(title || "").trim().slice(0, 240);
    const safeSource = String(sourceName || "").trim().slice(0, 255);
    if (!safeTitle || !safeSource) throw new TypeError("Document title and source name are required.");
    const expectedBlobPrefix = "dharm-ai/knowledge/" + identity.tenantId + "/";
    if (sourceBlobPath !== null && (typeof sourceBlobPath !== "string" ||
        sourceBlobPath.length < expectedBlobPrefix.length + 1 || sourceBlobPath.length > 512 ||
        !sourceBlobPath.startsWith(expectedBlobPrefix) || sourceBlobPath.includes("..") ||
        sourceBlobPath.includes("\\\\"))) {
      throw new TypeError("Invalid private source file reference.");
    }
    if ((sourceBlobPath === null) !== (sourceBlobSize === null)) {
      throw new TypeError("Private source file path and size must be provided together.");
    }
    if (sourceBlobSize !== null && (!Number.isInteger(sourceBlobSize) || sourceBlobSize < 1 || sourceBlobSize > 12 * 1024 * 1024)) {
      throw new RangeError("Source file size is outside the permitted limit.");
    }
    const allowedMimeTypes = new Set([
      "text/plain", "text/markdown", "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "image/png", "image/jpeg", "image/tiff",
    ]);
    if (!allowedMimeTypes.has(mimeType)) throw new TypeError("Unsupported knowledge document format.");
    const chunks = chunkKnowledgeText(safeText);
    let vectors = null;
    const embeddingReadiness = getDharmEmbeddingReadiness();
    if (embeddingReadiness.configured) {
      try {
        vectors = [];
        for (let offset = 0; offset < Math.min(chunks.length, 4); offset += 4) {
          const batch = await createDharmEmbeddings(chunks.slice(offset, Math.min(offset + 4, 4)));
          vectors.push(...(batch || []));
        }
      } catch {
        // Keep ingestion available; lexical retrieval remains the safe fallback.
        vectors = null;
      }
    }
    const embeddingModel = vectors ? embeddingReadiness.model : null;
    const digest = createHash("sha256").update(safeText, "utf8").digest("hex");
    return transaction(identity, async client => {
      const inserted = await client.query(
        `INSERT INTO dharm_knowledge_documents
          (tenant_id,product_id,uploaded_by,title,source_name,source_blob_path,source_blob_size,mime_type,content_sha256,status)
         VALUES ($1,'dharm-ai',$2,$3,$4,$5,$6,$7,$8,'processing')
         RETURNING id::text AS id,title,source_name AS "sourceName",content_sha256 AS "contentSha256"`,
        [identity.tenantId, identity.userId, safeTitle, safeSource, sourceBlobPath, sourceBlobSize, mimeType, digest],
      );
      const document = inserted.rows[0];
      if (!document?.id) throw new Error("Knowledge document insert returned no identifier.");
      for (let index = 0; index < chunks.length; index++) {
        await client.query(
          `INSERT INTO dharm_knowledge_chunks
            (document_id,tenant_id,product_id,chunk_index,content,token_estimate,embedding,embedding_model,embedding_updated_at)
           VALUES ($1::uuid,$2,'dharm-ai',$3,$4,$5,$6::vector,$7,CASE WHEN $6::vector IS NULL THEN NULL ELSE now() END)`,
          [document.id, identity.tenantId, index, chunks[index], Math.ceil(chunks[index].length / 4), vectors?.[index] ? toPgVector(vectors[index]) : null, vectors?.[index] ? embeddingModel : null],
        );
      }
      await client.query(
        "UPDATE dharm_knowledge_documents SET status='ready',updated_at=now() WHERE id=$1::uuid",
        [document.id],
      );
      return { ...document, chunkCount: chunks.length };
    });
  }
  async function search(identity, query, limit = 6) {
    assertIdentity(identity);
    const text = String(query || "").trim();
    if (text.length < 2 || text.length > 1000) throw new RangeError("Search query must contain 2 to 1000 characters.");
    const boundedLimit = Math.max(1, Math.min(Number.isInteger(limit) ? limit : 6, 10));
    let queryVector = null;
    try {
      const vectors = await createDharmEmbeddings([text], { taskType: "RETRIEVAL_QUERY" });
      if (vectors?.[0]) queryVector = toPgVector(vectors[0]);
    } catch {
      // Provider outage or quota exhaustion falls back to indexed lexical retrieval.
      queryVector = null;
    }
    return transaction(identity, async client => {
      const result = await client.query(
        `WITH lexical_candidates AS (
           SELECT c.id, ts_rank(c.content_tsv, plainto_tsquery('simple',$3)) AS lexical_score,
                  0::double precision AS semantic_score
           FROM dharm_knowledge_chunks c
           JOIN dharm_knowledge_documents d
             ON d.id=c.document_id AND d.tenant_id=c.tenant_id AND d.product_id=c.product_id
           WHERE c.tenant_id=$1 AND c.product_id='dharm-ai'
             AND d.status='ready' AND d.deleted_at IS NULL
             AND c.content_tsv @@ plainto_tsquery('simple',$3)
           ORDER BY lexical_score DESC
           LIMIT 30
         ), semantic_candidates AS (
           SELECT c.id, 0::double precision AS lexical_score,
                  (1 - (c.embedding <=> $4::vector))::double precision AS semantic_score
           FROM dharm_knowledge_chunks c
           JOIN dharm_knowledge_documents d
             ON d.id=c.document_id AND d.tenant_id=c.tenant_id AND d.product_id=c.product_id
           WHERE c.tenant_id=$1 AND c.product_id='dharm-ai'
             AND d.status='ready' AND d.deleted_at IS NULL
             AND c.embedding IS NOT NULL AND $4::vector IS NOT NULL
           ORDER BY c.embedding <=> $4::vector
           LIMIT 30
         ), candidates AS (
           SELECT id, max(lexical_score) AS lexical_score, max(semantic_score) AS semantic_score
           FROM (
             SELECT * FROM lexical_candidates
             UNION ALL
             SELECT * FROM semantic_candidates
           ) ranked
           GROUP BY id
         ), scored AS (
           SELECT id,
             (0.35 * lexical_score / NULLIF(max(lexical_score) OVER (),0)
              + 0.65 * semantic_score) AS combined_score
           FROM candidates
         )
         SELECT c.document_id::text AS "documentId", c.chunk_index AS "chunkIndex",
           c.content, d.title, d.source_name AS "sourceName",
           scored.combined_score AS score,
           CASE WHEN $4::vector IS NULL THEN 'lexical' ELSE 'hybrid' END AS "retrievalMode"
         FROM scored
         JOIN dharm_knowledge_chunks c ON c.id=scored.id
         JOIN dharm_knowledge_documents d
           ON d.id=c.document_id AND d.tenant_id=c.tenant_id AND d.product_id=c.product_id
         ORDER BY scored.combined_score DESC, c.document_id, c.chunk_index
         LIMIT $2`,
        [identity.tenantId, boundedLimit, text, queryVector],
      );
      return result.rows;
    });
  }
  async function recordAuditEvent(identity, { eventType, targetId = null, metadata = {} } = {}) {
    assertIdentity(identity);
    if (typeof eventType !== "string" || !/^[a-z][a-z0-9._:-]{0,119}$/.test(eventType)) {
      throw new TypeError("A valid audit event type is required.");
    }
    if (targetId !== null && (typeof targetId !== "string" || targetId.length > 255)) {
      throw new TypeError("Audit target identifier is invalid.");
    }
    if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
      throw new TypeError("Audit metadata must be a JSON object.");
    }
    let metadataJson;
    try {
      metadataJson = JSON.stringify(metadata);
    } catch {
      throw new TypeError("Audit metadata must be JSON serializable.");
    }
    if (typeof metadataJson !== "string") {
      throw new TypeError("Audit metadata must be JSON serializable.");
    }
    if (Buffer.byteLength(metadataJson, "utf8") > 8192) {
      throw new RangeError("Audit metadata exceeds the 8 KB limit.");
    }
    return transaction(identity, async client => {
      const result = await client.query(
        `INSERT INTO orion_security_audit_events
          (event_type, actor_user_id, tenant_id, target_id, metadata)
         VALUES ($1, $2::uuid, $3, $4, $5::jsonb)
         RETURNING id::text AS id, event_type AS "eventType", created_at AS "createdAt"`,
        [eventType, identity.userId, identity.tenantId, targetId, metadataJson],
      );
      return result.rows[0] || null;
    });
  }
  async function backfillEmbeddings(identity, limit = 100) {
    assertIdentity(identity);
    const boundedLimit = Math.max(1, Math.min(Number.isInteger(limit) ? limit : 4, 4));
    const readiness = getDharmEmbeddingReadiness();
    if (!readiness.configured) return { configured: false, processed: 0 };
    const pending = await transaction(identity, async client => {
      const result = await client.query(
        `SELECT c.id::text AS id, c.content
         FROM dharm_knowledge_chunks c
         JOIN dharm_knowledge_documents d
           ON d.id=c.document_id AND d.tenant_id=c.tenant_id AND d.product_id=c.product_id
         WHERE c.tenant_id=$1 AND c.product_id='dharm-ai'
           AND d.status='ready' AND d.deleted_at IS NULL
           AND c.embedding IS NULL
         ORDER BY d.created_at, c.document_id, c.chunk_index
         LIMIT $2`,
        [identity.tenantId, boundedLimit],
      );
      return result.rows;
    });
    let processed = 0;
    for (let offset = 0; offset < pending.length; offset += 4) {
      const batch = pending.slice(offset, offset + 4);
      const vectors = await createDharmEmbeddings(batch.map(row => row.content));
      if (!vectors) break;
      await transaction(identity, async client => {
        for (let index = 0; index < batch.length; index++) {
          await client.query(
            `UPDATE dharm_knowledge_chunks
             SET embedding=$2::vector, embedding_model=$3, embedding_updated_at=now()
             WHERE id=$1::uuid AND tenant_id=$4 AND product_id='dharm-ai' AND embedding IS NULL`,
            [batch[index].id, toPgVector(vectors[index]), readiness.model, identity.tenantId],
          );
        }
      });
      processed += batch.length;
    }
    return { configured: true, processed };
  }
  async function listDocuments(identity, limit = 50) {
    const boundedLimit = Math.max(1, Math.min(Number.isInteger(limit) ? limit : 50, 100));
    return transaction(identity, async client => {
      const result = await client.query(
        `SELECT id::text AS id, title, source_name AS "sourceName", mime_type AS "mimeType",
          content_sha256 AS "contentSha256", (source_blob_path IS NOT NULL) AS "hasSourceFile", status, created_at AS "createdAt",
          updated_at AS "updatedAt"
         FROM dharm_knowledge_documents
         WHERE tenant_id=$1 AND product_id='dharm-ai' AND deleted_at IS NULL
         ORDER BY created_at DESC LIMIT $2`,
        [identity.tenantId, boundedLimit],
      );
      return result.rows;
    });
  }
  async function getDocumentDownload(identity, documentId) {
    if (!UUID.test(documentId || "")) throw new TypeError("A valid document ID is required.");
    return transaction(identity, async client => {
      const result = await client.query(
        `SELECT source_blob_path AS "blobPath", source_name AS "sourceName",
          mime_type AS "mimeType", status
         FROM dharm_knowledge_documents
         WHERE id=$1::uuid AND tenant_id=$2 AND product_id='dharm-ai'
           AND status='ready' AND deleted_at IS NULL`,
        [documentId, identity.tenantId],
      );
      return result.rows[0] || null;
    });
  }
  async function deleteDocument(identity, documentId) {
    if (!UUID.test(documentId || "")) throw new TypeError("A valid document ID is required.");
    return transaction(identity, async client => {
      const result = await client.query(
        `UPDATE dharm_knowledge_documents
         SET status='deleted', deleted_at=now(), updated_at=now()
         WHERE id=$1::uuid AND tenant_id=$2 AND product_id='dharm-ai'
           AND status <> 'deleted' AND deleted_at IS NULL
         RETURNING id::text AS id, source_blob_path AS "blobPath"`,
        [documentId, identity.tenantId],
      );
      return { deleted: result.rowCount === 1, id: result.rows[0]?.id || null, blobPath: result.rows[0]?.blobPath || null };
    });
  }
  return Object.freeze({ ingestText, search, recordAuditEvent, backfillEmbeddings, listDocuments, getDocumentDownload, deleteDocument });
}
