-- DHARM AI / ORION runtime hardening: append-only audit and read-only migration ledger.
-- Run only after the dedicated orion_runtime role has been provisioned.
-- The migration runner applies this using the privileged migration credential.
BEGIN;

REVOKE ALL PRIVILEGES ON TABLE public.orion_security_audit_events FROM orion_runtime;
REVOKE ALL PRIVILEGES (id, event_type, actor_user_id, tenant_id, target_id, metadata, created_at)
  ON TABLE public.orion_security_audit_events FROM orion_runtime;
GRANT SELECT, INSERT ON TABLE public.orion_security_audit_events TO orion_runtime;

REVOKE ALL PRIVILEGES ON TABLE public.orion_schema_migrations FROM orion_runtime;
REVOKE ALL PRIVILEGES (migration_name, applied_at)
  ON TABLE public.orion_schema_migrations FROM orion_runtime;
GRANT SELECT ON TABLE public.orion_schema_migrations TO orion_runtime;

ALTER TABLE public.orion_security_audit_events FORCE ROW LEVEL SECURITY;

COMMIT;
