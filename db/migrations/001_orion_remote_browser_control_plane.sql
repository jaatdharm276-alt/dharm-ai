-- ORION remote-browser control plane: PostgreSQL baseline schema.
-- Apply only after provisioning a dedicated PostgreSQL database and reviewing
-- role grants. This migration creates schema; it does not connect the app.
BEGIN;

CREATE TABLE IF NOT EXISTS orion_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_provider text NOT NULL,
  provider_subject text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  disabled_at timestamptz,
  UNIQUE (auth_provider, provider_subject)
);

CREATE TABLE IF NOT EXISTS orion_tenants (
  id text PRIMARY KEY CHECK (id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{2,127}$'),
  display_name text NOT NULL CHECK (length(display_name) BETWEEN 1 AND 160),
  created_at timestamptz NOT NULL DEFAULT now(),
  disabled_at timestamptz
);

CREATE TABLE IF NOT EXISTS orion_tenant_memberships (
  user_id uuid NOT NULL REFERENCES orion_users(id) ON DELETE RESTRICT,
  tenant_id text NOT NULL REFERENCES orion_tenants(id) ON DELETE RESTRICT,
  role text NOT NULL CHECK (role IN ('owner','admin','member')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  PRIMARY KEY (user_id, tenant_id),
  CHECK ((active AND revoked_at IS NULL) OR (NOT active AND revoked_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS orion_memberships_tenant_active_idx
  ON orion_tenant_memberships (tenant_id, user_id) WHERE active;

CREATE TABLE IF NOT EXISTS orion_owner_browser_policy (
  policy_key text PRIMARY KEY DEFAULT 'global' CHECK (policy_key = 'global'),
  enabled boolean NOT NULL DEFAULT false,
  kill_switch boolean NOT NULL DEFAULT true,
  provider text NOT NULL DEFAULT 'cloudflare-browser-run'
    CHECK (provider = 'cloudflare-browser-run'),
  max_browser_ms integer NOT NULL DEFAULT 10000
    CHECK (max_browser_ms BETWEEN 1000 AND 15000),
  max_concurrent_sessions integer NOT NULL DEFAULT 1
    CHECK (max_concurrent_sessions BETWEEN 1 AND 3),
  max_spend_minor bigint NOT NULL DEFAULT 0 CHECK (max_spend_minor >= 0),
  currency char(3) NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  approval_id uuid,
  approval_expires_at timestamptz,
  version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES orion_users(id) ON DELETE RESTRICT,
  CHECK (NOT enabled OR (NOT kill_switch AND approval_id IS NOT NULL AND approval_expires_at IS NOT NULL))
);

INSERT INTO orion_owner_browser_policy (policy_key, enabled, kill_switch)
VALUES ('global', false, true)
ON CONFLICT (policy_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS orion_browser_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id text NOT NULL REFERENCES orion_tenants(id) ON DELETE RESTRICT,
  provider text NOT NULL CHECK (provider = 'cloudflare-browser-run'),
  operations text[] NOT NULL CHECK (cardinality(operations) > 0),
  max_browser_ms integer NOT NULL CHECK (max_browser_ms BETWEEN 1000 AND 15000),
  max_spend_minor bigint NOT NULL CHECK (max_spend_minor >= 0),
  currency char(3) NOT NULL DEFAULT 'INR' CHECK (currency = 'INR'),
  approved_by uuid NOT NULL REFERENCES orion_users(id) ON DELETE RESTRICT,
  approved_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CHECK (expires_at > approved_at)
);
CREATE INDEX IF NOT EXISTS orion_browser_approvals_active_idx
  ON orion_browser_approvals (tenant_id, expires_at) WHERE revoked_at IS NULL;

ALTER TABLE orion_owner_browser_policy
  DROP CONSTRAINT IF EXISTS orion_owner_browser_policy_approval_id_fkey;
ALTER TABLE orion_owner_browser_policy
  ADD CONSTRAINT orion_owner_browser_policy_approval_id_fkey
  FOREIGN KEY (approval_id) REFERENCES orion_browser_approvals(id) ON DELETE RESTRICT;

CREATE TABLE IF NOT EXISTS orion_usage_reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  approval_id uuid NOT NULL REFERENCES orion_browser_approvals(id) ON DELETE RESTRICT,
  tenant_id text NOT NULL REFERENCES orion_tenants(id) ON DELETE RESTRICT,
  provider text NOT NULL CHECK (provider = 'cloudflare-browser-run'),
  operation text NOT NULL,
  idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 200),
  reserved_spend_minor bigint NOT NULL CHECK (reserved_spend_minor >= 0),
  reserved_browser_ms integer NOT NULL CHECK (reserved_browser_ms BETWEEN 1000 AND 15000),
  state text NOT NULL DEFAULT 'reserved'
    CHECK (state IN ('reserved','settled','released','failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz,
  UNIQUE (tenant_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS orion_usage_reservations_approval_idx
  ON orion_usage_reservations (approval_id, state, created_at);

CREATE TABLE IF NOT EXISTS orion_browser_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id uuid NOT NULL UNIQUE REFERENCES orion_usage_reservations(id) ON DELETE RESTRICT,
  tenant_id text NOT NULL REFERENCES orion_tenants(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES orion_users(id) ON DELETE RESTRICT,
  provider text NOT NULL CHECK (provider = 'cloudflare-browser-run'),
  provider_session_id text,
  state text NOT NULL DEFAULT 'allocating'
    CHECK (state IN ('allocating','active','terminating','terminated','failed')),
  started_at timestamptz,
  expires_at timestamptz NOT NULL,
  terminated_at timestamptz,
  termination_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS orion_browser_sessions_active_idx
  ON orion_browser_sessions (state, expires_at)
  WHERE state IN ('allocating','active','terminating');
CREATE INDEX IF NOT EXISTS orion_browser_sessions_tenant_idx
  ON orion_browser_sessions (tenant_id, created_at DESC);

CREATE TABLE IF NOT EXISTS orion_security_audit_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_type text NOT NULL CHECK (length(event_type) BETWEEN 1 AND 120),
  actor_user_id uuid REFERENCES orion_users(id) ON DELETE RESTRICT,
  tenant_id text REFERENCES orion_tenants(id) ON DELETE RESTRICT,
  target_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orion_security_audit_timeline_idx
  ON orion_security_audit_events (created_at DESC);
CREATE INDEX IF NOT EXISTS orion_security_audit_tenant_idx
  ON orion_security_audit_events (tenant_id, created_at DESC);

-- Prevent accidental mutation of audit history by the application role.
CREATE OR REPLACE FUNCTION orion_reject_audit_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'ORION security audit events are append-only';
END;
$$;
DROP TRIGGER IF EXISTS orion_security_audit_no_update ON orion_security_audit_events;
CREATE TRIGGER orion_security_audit_no_update
  BEFORE UPDATE OR DELETE ON orion_security_audit_events
  FOR EACH ROW EXECUTE FUNCTION orion_reject_audit_mutation();

-- Tenant RLS: server code must SET LOCAL orion.tenant_id inside each
-- transaction after resolving membership from the verified auth principal.
ALTER TABLE orion_tenant_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE orion_browser_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE orion_usage_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE orion_browser_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE orion_security_audit_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS orion_membership_tenant_scope ON orion_tenant_memberships;
CREATE POLICY orion_membership_tenant_scope ON orion_tenant_memberships
  USING (tenant_id = current_setting('orion.tenant_id', true)
      OR user_id::text = current_setting('orion.user_id', true))
  WITH CHECK (tenant_id = current_setting('orion.tenant_id', true));

DROP POLICY IF EXISTS orion_approval_tenant_scope ON orion_browser_approvals;
CREATE POLICY orion_approval_tenant_scope ON orion_browser_approvals
  USING (tenant_id = current_setting('orion.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('orion.tenant_id', true));

DROP POLICY IF EXISTS orion_reservation_tenant_scope ON orion_usage_reservations;
CREATE POLICY orion_reservation_tenant_scope ON orion_usage_reservations
  USING (tenant_id = current_setting('orion.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('orion.tenant_id', true));

DROP POLICY IF EXISTS orion_session_tenant_scope ON orion_browser_sessions;
CREATE POLICY orion_session_tenant_scope ON orion_browser_sessions
  USING (tenant_id = current_setting('orion.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('orion.tenant_id', true));

DROP POLICY IF EXISTS orion_audit_tenant_scope ON orion_security_audit_events;
CREATE POLICY orion_audit_tenant_scope ON orion_security_audit_events
  USING (tenant_id = current_setting('orion.tenant_id', true))
  WITH CHECK (tenant_id = current_setting('orion.tenant_id', true));

COMMIT;
