-- DHARM AI Phase 2: semantic embeddings and hybrid retrieval.
-- Additive only. Existing lexical search remains available when embeddings are not configured.
BEGIN;

CREATE EXTENSION IF NOT EXISTS vector;

ALTER TABLE dharm_knowledge_chunks
  ADD COLUMN IF NOT EXISTS embedding vector(1536),
  ADD COLUMN IF NOT EXISTS embedding_model text,
  ADD COLUMN IF NOT EXISTS embedding_updated_at timestamptz;

CREATE INDEX IF NOT EXISTS dharm_knowledge_chunks_embedding_hnsw_idx
  ON dharm_knowledge_chunks USING hnsw (embedding vector_cosine_ops)
  WITH (m = 16, ef_construction = 64)
  WHERE embedding IS NOT NULL;

CREATE INDEX IF NOT EXISTS dharm_knowledge_chunks_embedding_pending_idx
  ON dharm_knowledge_chunks (tenant_id, product_id, document_id, chunk_index)
  WHERE embedding IS NULL;

DO $
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'orion_runtime') THEN
    EXECUTE 'GRANT UPDATE (embedding, embedding_model, embedding_updated_at) ON TABLE dharm_knowledge_chunks TO orion_runtime';
  END IF;
END
$;

COMMIT;
