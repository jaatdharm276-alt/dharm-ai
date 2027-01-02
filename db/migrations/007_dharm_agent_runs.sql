-- DHARM AI Phase 1: durable, tenant-isolated Agent run metadata and lifecycle events.
-- Store lifecycle metadata only; prompts, transcripts, tool arguments and result bodies
-- are intentionally not persisted by this schema.
BEGIN;

CREATE TABLE IF NOT EXISTS dharm_agent_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  tenant_id text NOT NULL,
  request_id varchar(80) NOT NULL CHECK (request_id ~ '^[A-Za-z0-9_-]{16,80}$'),
  task_mode text NOT NULL DEFAULT 'agent'
    CHECK (task_mode IN ('chat','study','work','content','agent')),
  status text NOT NULL DEFAULT 'created'
    CHECK (status IN ('created','planning','running','verifying','completed','cancelled','failed')),
  failure_code varchar(80),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  parent_run_id uuid,
  retry_count smallint NOT NULL DEFAULT 0 CHECK (retry_count BETWEEN 0 AND 3),
  FOREIGN KEY (user_id, tenant_id)
    REFERENCES orion_tenant_memberships (user_id, tenant_id) ON DELETE RESTRICT,
  UNIQUE (id, user_id, tenant_id),
  FOREIGN KEY (parent_run_id, user_id, tenant_id)
    REFERENCES dharm_agent_runs (id, user_id, tenant_id) ON DELETE CASCADE,
  UNIQUE (user_id, tenant_id, request_id),
  CHECK ((parent_run_id IS NULL AND retry_count = 0) OR (parent_run_id IS NOT NULL AND retry_count > 0)),
  CHECK (parent_run_id IS NULL OR parent_run_id <> id),
  CHECK ((status IN ('completed','cancelled','failed')) = (completed_at IS NOT NULL)),
  CHECK (failure_code IS NULL OR failure_code ~ '^[A-Z0-9_-]{1,80}$')
);
CREATE INDEX IF NOT EXISTS dharm_agent_runs_user_timeline_idx
  ON dharm_agent_runs (user_id, tenant_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS dharm_agent_runs_one_retry_per_parent_idx
  ON dharm_agent_runs (parent_run_id) WHERE parent_run_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS dharm_agent_runs_parent_idx
  ON dharm_agent_runs (parent_run_id) WHERE parent_run_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS dharm_agent_runs_active_idx
  ON dharm_agent_runs (tenant_id, status, updated_at)
  WHERE status IN ('created','planning','running','verifying');

CREATE TABLE IF NOT EXISTS dharm_agent_run_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL,
  user_id uuid NOT NULL,
  tenant_id text NOT NULL,
  sequence integer NOT NULL CHECK (sequence > 0),
  event_type text NOT NULL CHECK (event_type IN ('status','done')),
  state text NOT NULL
    CHECK (state IN ('created','planning','running','verifying','completed','cancelled','failed')),
  detail varchar(240) NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (run_id, user_id, tenant_id)
    REFERENCES dharm_agent_runs (id, user_id, tenant_id) ON DELETE CASCADE,
  UNIQUE (run_id, sequence),
  CHECK ((state IN ('completed','cancelled','failed')) = (event_type = 'done'))
);
CREATE INDEX IF NOT EXISTS dharm_agent_run_events_timeline_idx
  ON dharm_agent_run_events (run_id, sequence);

ALTER TABLE dharm_agent_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE dharm_agent_runs FORCE ROW LEVEL SECURITY;
ALTER TABLE dharm_agent_run_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE dharm_agent_run_events FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS dharm_agent_runs_tenant_scope ON dharm_agent_runs;
CREATE POLICY dharm_agent_runs_tenant_scope ON dharm_agent_runs
  USING (
    user_id::text = current_setting('orion.user_id', true)
    AND tenant_id = current_setting('orion.tenant_id', true)
    AND EXISTS (
      SELECT 1 FROM orion_tenant_memberships m
      WHERE m.user_id = dharm_agent_runs.user_id
        AND m.tenant_id = dharm_agent_runs.tenant_id
        AND m.active = true AND m.revoked_at IS NULL
    )
  )
  WITH CHECK (
    user_id::text = current_setting('orion.user_id', true)
    AND tenant_id = current_setting('orion.tenant_id', true)
    AND EXISTS (
      SELECT 1 FROM orion_tenant_memberships m
      WHERE m.user_id = dharm_agent_runs.user_id
        AND m.tenant_id = dharm_agent_runs.tenant_id
        AND m.active = true AND m.revoked_at IS NULL
    )
  );

DROP POLICY IF EXISTS dharm_agent_run_events_tenant_scope ON dharm_agent_run_events;
CREATE POLICY dharm_agent_run_events_tenant_scope ON dharm_agent_run_events
  USING (
    user_id::text = current_setting('orion.user_id', true)
    AND tenant_id = current_setting('orion.tenant_id', true)
    AND EXISTS (
      SELECT 1 FROM dharm_agent_runs r
      WHERE r.id = dharm_agent_run_events.run_id
        AND r.user_id = dharm_agent_run_events.user_id
        AND r.tenant_id = dharm_agent_run_events.tenant_id
    )
  )
  WITH CHECK (
    user_id::text = current_setting('orion.user_id', true)
    AND tenant_id = current_setting('orion.tenant_id', true)
    AND EXISTS (
      SELECT 1 FROM dharm_agent_runs r
      WHERE r.id = dharm_agent_run_events.run_id
        AND r.user_id = dharm_agent_run_events.user_id
        AND r.tenant_id = dharm_agent_run_events.tenant_id
    )
  );

COMMIT;
