-- DHARM AI Phase 1: tenant- and product-isolated knowledge storage.
-- Additive migration. Retrieval v1 uses PostgreSQL full-text search; vector
-- embeddings are deliberately deferred until provider/model and data policy
-- are explicitly configured. No existing records are modified.
BEGIN;

CREATE TABLE IF NOT EXISTS dharm_knowledge_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL REFERENCES orion_tenants(id) ON DELETE RESTRICT,
  product_id text NOT NULL DEFAULT 'dharm-ai'
    CHECK (product_id = 'dharm-ai'),
  uploaded_by uuid NOT NULL REFERENCES orion_users(id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 240),
  source_name text NOT NULL CHECK (length(trim(source_name)) BETWEEN 1 AND 255),
  source_blob_path text CHECK (source_blob_path IS NULL OR length(source_blob_path) BETWEEN 1 AND 512),
  source_blob_size bigint CHECK (source_blob_size IS NULL OR source_blob_size BETWEEN 1 AND 12582912),
  mime_type text NOT NULL CHECK (length(trim(mime_type)) BETWEEN 1 AND 120),
  content_sha256 char(64) NOT NULL CHECK (content_sha256 ~ '^[a-f0-9]{64}$'),
  status text NOT NULL DEFAULT 'ready'
    CHECK (status IN ('processing','ready','failed','deleted')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (pg_column_size(metadata) <= 16384),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  UNIQUE (id, tenant_id, product_id),
  CHECK ((status = 'deleted') = (deleted_at IS NOT NULL))
);
ALTER TABLE dharm_knowledge_documents ADD COLUMN IF NOT EXISTS source_blob_path text CHECK (source_blob_path IS NULL OR length(source_blob_path) BETWEEN 1 AND 512);
ALTER TABLE dharm_knowledge_documents ADD COLUMN IF NOT EXISTS source_blob_size bigint CHECK (source_blob_size IS NULL OR source_blob_size BETWEEN 1 AND 12582912);
CREATE INDEX IF NOT EXISTS dharm_knowledge_documents_scope_idx
  ON dharm_knowledge_documents (tenant_id, product_id, created_at DESC)
  WHERE status = 'ready' AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS dharm_knowledge_documents_hash_idx
  ON dharm_knowledge_documents (tenant_id, product_id, content_sha256);

CREATE TABLE IF NOT EXISTS dharm_knowledge_chunks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL,
  tenant_id text NOT NULL,
  product_id text NOT NULL DEFAULT 'dharm-ai'
    CHECK (product_id = 'dharm-ai'),
  chunk_index integer NOT NULL CHECK (chunk_index >= 0),
  content text NOT NULL CHECK (length(trim(content)) BETWEEN 1 AND 12000),
  content_tsv tsvector GENERATED ALWAYS AS
    (to_tsvector('simple', coalesce(content, ''))) STORED,
  token_estimate integer NOT NULL DEFAULT 0 CHECK (token_estimate BETWEEN 0 AND 10000),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (pg_column_size(metadata) <= 8192),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (document_id, tenant_id, product_id)
    REFERENCES dharm_knowledge_documents (id, tenant_id, product_id)
    ON DELETE CASCADE,
  UNIQUE (document_id, chunk_index)
);
CREATE INDEX IF NOT EXISTS dharm_knowledge_chunks_scope_idx
  ON dharm_knowledge_chunks (tenant_id, product_id, document_id);
CREATE INDEX IF NOT EXISTS dharm_knowledge_chunks_fts_idx
  ON dharm_knowledge_chunks USING gin (content_tsv);

ALTER TABLE dharm_knowledge_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE dharm_knowledge_documents FORCE ROW LEVEL SECURITY;
ALTER TABLE dharm_knowledge_chunks ENABLE ROW LEVEL SECURITY;
ALTER TABLE dharm_knowledge_chunks FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS dharm_knowledge_documents_tenant_scope ON dharm_knowledge_documents;
CREATE POLICY dharm_knowledge_documents_tenant_scope
  ON dharm_knowledge_documents
  USING (
    tenant_id = current_setting('orion.tenant_id', true)
    AND product_id = 'dharm-ai'
    AND current_setting('orion.user_id', true) IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM orion_tenant_memberships m
      WHERE m.tenant_id = dharm_knowledge_documents.tenant_id
        AND m.user_id::text = current_setting('orion.user_id', true)
        AND m.active = true AND m.revoked_at IS NULL
    )
  )
  WITH CHECK (
    tenant_id = current_setting('orion.tenant_id', true)
    AND product_id = 'dharm-ai'
    AND uploaded_by::text = current_setting('orion.user_id', true)
    AND EXISTS (
      SELECT 1 FROM orion_tenant_memberships m
      WHERE m.tenant_id = dharm_knowledge_documents.tenant_id
        AND m.user_id::text = current_setting('orion.user_id', true)
        AND m.active = true AND m.revoked_at IS NULL
    )
  );

DROP POLICY IF EXISTS dharm_knowledge_chunks_tenant_scope ON dharm_knowledge_chunks;
CREATE POLICY dharm_knowledge_chunks_tenant_scope
  ON dharm_knowledge_chunks
  USING (
    tenant_id = current_setting('orion.tenant_id', true)
    AND product_id = 'dharm-ai'
    AND EXISTS (
      SELECT 1 FROM dharm_knowledge_documents d
      WHERE d.id = dharm_knowledge_chunks.document_id
        AND d.tenant_id = dharm_knowledge_chunks.tenant_id
        AND d.product_id = dharm_knowledge_chunks.product_id
        AND d.status = 'ready' AND d.deleted_at IS NULL
    )
  )
  WITH CHECK (
    tenant_id = current_setting('orion.tenant_id', true)
    AND product_id = 'dharm-ai'
    AND EXISTS (
      SELECT 1 FROM dharm_knowledge_documents d
      WHERE d.id = dharm_knowledge_chunks.document_id
        AND d.tenant_id = dharm_knowledge_chunks.tenant_id
        AND d.product_id = dharm_knowledge_chunks.product_id
        AND d.status IN ('processing','ready')
    )
  );

COMMIT;
