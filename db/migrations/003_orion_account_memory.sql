-- DHARM AI unified intelligence: account-scoped memory with explicit cloud-sync consent.
-- Apply after 002_orion_auth_sessions.sql. No existing local memories are uploaded automatically.
BEGIN;

CREATE TABLE IF NOT EXISTS orion_memory_sync_preferences (
  user_id uuid NOT NULL REFERENCES orion_users(id) ON DELETE CASCADE,
  tenant_id text NOT NULL REFERENCES orion_tenants(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  granted_at timestamptz,
  revoked_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, tenant_id),
  CHECK ((enabled AND granted_at IS NOT NULL AND revoked_at IS NULL)
      OR (NOT enabled AND revoked_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS orion_memory_sync_preferences_tenant_idx
  ON orion_memory_sync_preferences (tenant_id, user_id) WHERE enabled;

CREATE TABLE IF NOT EXISTS orion_user_memories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES orion_users(id) ON DELETE CASCADE,
  tenant_id text NOT NULL REFERENCES orion_tenants(id) ON DELETE CASCADE,
  content varchar(300) NOT NULL CHECK (length(trim(content)) BETWEEN 1 AND 300),
  category text CHECK (category IN ('preference','project','workflow','personal','other')),
  tags text[] NOT NULL DEFAULT '{}',
  pinned boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  CHECK (cardinality(tags) <= 8)
);
CREATE INDEX IF NOT EXISTS orion_user_memories_lookup_idx
  ON orion_user_memories (tenant_id, user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS orion_user_memories_expiry_idx
  ON orion_user_memories (expires_at) WHERE expires_at IS NOT NULL;

ALTER TABLE orion_memory_sync_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE orion_user_memories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS orion_memory_preferences_self ON orion_memory_sync_preferences;
CREATE POLICY orion_memory_preferences_self ON orion_memory_sync_preferences
  USING (user_id::text = current_setting('orion.user_id', true)
      AND tenant_id = current_setting('orion.tenant_id', true))
  WITH CHECK (user_id::text = current_setting('orion.user_id', true)
      AND tenant_id = current_setting('orion.tenant_id', true));

DROP POLICY IF EXISTS orion_user_memories_self ON orion_user_memories;
CREATE POLICY orion_user_memories_self ON orion_user_memories
  USING (user_id::text = current_setting('orion.user_id', true)
      AND tenant_id = current_setting('orion.tenant_id', true)
      AND EXISTS (
        SELECT 1 FROM orion_memory_sync_preferences p
        WHERE p.user_id=orion_user_memories.user_id
          AND p.tenant_id=orion_user_memories.tenant_id AND p.enabled=true
      ))
  WITH CHECK (user_id::text = current_setting('orion.user_id', true)
      AND tenant_id = current_setting('orion.tenant_id', true)
      AND EXISTS (
        SELECT 1 FROM orion_memory_sync_preferences p
        WHERE p.user_id=orion_user_memories.user_id
          AND p.tenant_id=orion_user_memories.tenant_id AND p.enabled=true
      ));

COMMIT;
