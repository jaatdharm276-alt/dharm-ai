-- ORION authentication sessions and bootstrap tenant provisioning.
-- Apply after 001_orion_remote_browser_control_plane.sql.
BEGIN;

CREATE TABLE IF NOT EXISTS orion_auth_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES orion_users(id) ON DELETE CASCADE,
  token_hash char(64) NOT NULL UNIQUE CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CHECK (expires_at > created_at)
);
CREATE INDEX IF NOT EXISTS orion_auth_sessions_user_active_idx
  ON orion_auth_sessions (user_id, expires_at)
  WHERE revoked_at IS NULL;

ALTER TABLE orion_auth_sessions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS orion_auth_session_self ON orion_auth_sessions;
CREATE POLICY orion_auth_session_self ON orion_auth_sessions
  USING (user_id::text = current_setting('orion.user_id', true)
      OR token_hash = current_setting('orion.auth_token_hash', true))
  WITH CHECK (user_id::text = current_setting('orion.user_id', true));

COMMIT;
