-- Tighten runtime access to append-only audit history and migration metadata.
-- Apply after 003_orion_account_memory.sql using the privileged migration role.
BEGIN;

REVOKE ALL PRIVILEGES ON TABLE public.orion_security_audit_events FROM orion_runtime;
GRANT SELECT, INSERT ON TABLE public.orion_security_audit_events TO orion_runtime;

REVOKE ALL PRIVILEGES ON TABLE public.orion_schema_migrations FROM orion_runtime;
GRANT SELECT ON TABLE public.orion_schema_migrations TO orion_runtime;

COMMIT;
