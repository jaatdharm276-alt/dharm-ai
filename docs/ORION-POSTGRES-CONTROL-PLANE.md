# ORION PostgreSQL Control-Plane Schema

This is the first persistence foundation for the remote-browser security controls. It is a PostgreSQL migration, deliberately independent of Supabase, Neon, or another hosting vendor. It does **not** provision a database, add credentials, connect application routes, or prove production security.

## Tables

- `orion_users`: maps verified external auth subjects to internal user IDs.
- `orion_tenants` and `orion_tenant_memberships`: active tenant membership and role.
- `orion_owner_browser_policy`: one global owner-controlled policy row, disabled and kill-switched by default, with optimistic version number.
- `orion_browser_approvals`: bounded, expiring provider/operation approvals scoped to one tenant.
- `orion_usage_reservations`: unique per-tenant idempotency key and reservation state for transactional spend accounting.
- `orion_browser_sessions`: durable registry for cross-instance emergency termination.
- `orion_security_audit_events`: metadata-only append-only audit events.

## Required production transaction rules

1. Authenticate with the chosen identity provider, then map its verified immutable subject to `orion_users`.
2. Before tenant resolution, set the verified internal user ID transaction-locally with parameterized `set_config('orion.user_id', $1, true)`; this permits the authenticated user to read only their own membership rows. Never take this value from request input.
3. Load active membership server-side, then set the verified tenant with parameterized `set_config('orion.tenant_id', $1, true)`. Never accept tenant IDs or roles from request input.
4. Lock the owner policy and applicable approval rows; verify approval scope/expiry and policy version.
5. Reserve usage with a unique `(tenant_id, idempotency_key)` and atomic aggregate/cap check in the same transaction. Concurrent reservations must not exceed approved budget or concurrency.
6. Insert the browser-session row before/with provider allocation; update its state as the provider session is acquired and terminated.
7. Kill switch transaction first flips policy to disabled + kill_switch and commits. Then enumerate active sessions from the durable registry and issue provider termination; record every result. Allocation must re-check policy inside its reservation transaction to close the race.
8. Insert audit metadata only. Never store page bodies, cookies, passwords, auth headers, typed secrets, or sensitive query strings in audit metadata.

## Important implementation cautions

- RLS is defense in depth, not authentication. The app's database role must not have `BYPASSRLS`; do not use a superuser in runtime.
- Tenant-scoped queries must always run in a transaction with a transaction-local tenant setting. A missing setting should match no tenant rows.
- The owner policy and global kill switch are control-plane data. Expose them only through owner-authenticated server functions, not tenant client routes.
- Audit trigger protects against ordinary UPDATE/DELETE. Runtime role grants should also deny those operations. Database administrators can still alter the database; use restricted roles and backups.
- This schema is a baseline. Before applying it, review it with the chosen PostgreSQL host and create separate migration, runtime, and break-glass roles. The migration owner must own the audit trigger; runtime should have INSERT/SELECT only on audit events.
- `gen_random_uuid()` is available in supported modern PostgreSQL versions. Confirm the target server version before applying.

## Not yet connected

No database URL, auth provider, migrations runner, runtime repository adapter, or Cloudflare account credentials are present in the checked-in app configuration. Do not turn on browser allocation until these are connected and tested.
