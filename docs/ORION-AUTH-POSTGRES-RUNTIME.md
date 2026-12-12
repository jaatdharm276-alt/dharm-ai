# ORION Authentication and PostgreSQL Runtime

This is the first-workstream implementation for the remote-browser project. It adds GitHub OAuth login and PostgreSQL-backed sessions. It does not enable browser allocation or implement the Owner Control Room.

## Runtime components

- `lib/orion-db.mjs`: pooled PostgreSQL connection using the least-privilege `DATABASE_URL`; production requires TLS (`DATABASE_SSL=require`).
- `lib/orion-auth.mjs`: OAuth state protection, code exchange, verified GitHub user lookup, opaque session token, SHA-256 token hash, and HttpOnly cookie helpers.
- `app/api/auth/github`: login redirect and callback.
- `app/api/auth/session`: no-store login status.
- `app/api/auth/logout`: same-origin logout with server-side session revocation.
- `lib/orion-auth-identity.mjs`: maps the session cookie to the internal ORION user UUID and active tenant membership.
- `lib/orion-postgres-remote-browser-store.mjs`: provisions a per-user tenant and persists/revokes login sessions.
- `db/migrations/002_orion_auth_sessions.sql`: durable token-hash session table with row-level security.

## Server environment

Set values in deployment settings, never in `NEXT_PUBLIC_*` variables:

- `DATABASE_URL`: least-privilege PostgreSQL runtime connection.
- `DATABASE_SSL=require`: required in production.
- `ORION_MIGRATION_DATABASE_URL`: separate migration-owner connection; do not reuse the runtime role in production.
- `ORION_MIGRATION_DATABASE_SSL=require`: required for production migrations.
- `ORION_GITHUB_OAUTH_CLIENT_ID` and `ORION_GITHUB_OAUTH_CLIENT_SECRET`.
- `ORION_GITHUB_OAUTH_REDIRECT_URI`: exact HTTPS callback URL, e.g. `https://YOUR_DOMAIN/api/auth/github/callback`.
- `ORION_AUTH_SESSION_SECRET`: cryptographically random secret with at least 32 characters.
- `ORION_BOOTSTRAP_GITHUB_USER_ID`: optional numeric GitHub user ID assigned owner role in that user's own workspace. Other users receive member.

## Database rollout

1. Provision a dedicated PostgreSQL database with TLS.
2. Apply migrations in order using the migration-owner role.
3. Create separate migration-owner and runtime roles. The runtime role must not be superuser and must not have `BYPASSRLS`; grant only required table operations. Keep owner-policy writes restricted.
4. Configure the GitHub OAuth App callback URL exactly as `ORION_GITHUB_OAUTH_REDIRECT_URI`.
5. Set the server environment values and verify `/api/auth/github`, `/api/auth/session`, and `/api/auth/logout`.
6. Confirm that only the SHA-256 token hash is stored in the session table.

## Migration runner

Run `npm run db:migrate`. In production, it uses `ORION_MIGRATION_DATABASE_URL` and `ORION_MIGRATION_DATABASE_SSL=require`; the application continues to use `DATABASE_URL` and `DATABASE_SSL=require`. The migration-owner URL falls back to `DATABASE_URL` only for local/disposable CI environments. Migrations are ordered, serialized with a PostgreSQL advisory lock, and recorded in `orion_schema_migrations`.

## Identity provisioning

The OAuth callback verifies the GitHub identity before provisioning the internal user UUID, personal tenant, and active membership. The optional bootstrap GitHub numeric ID assigns owner only to that exact account. The auth identity resolver reads the opaque session cookie and resolves the active membership from PostgreSQL; request-supplied user or tenant IDs are not trusted.

## Release gate

The code and disposable-PostgreSQL CI checks are not proof of a live production setup. The Vercel-managed Neon project `neon-violet-xylophone` is visible in the Neon Console with a single default `main` branch and one 0.25 CU compute. Vercel has Neon-generated `DATABASE_URL` and related database environment-variable entries for Preview and Production. Secret values were not inspected, and a successful live SQL connection has not yet been demonstrated. No live OAuth login has been completed. Keep the feature fail-closed until external configuration and live tests are complete. This does not authorize paid services, merge, deployment, or starting the Owner Control Room workstream.

## Account-memory runtime grants

The application connection must use a non-owner, non-superuser PostgreSQL role with `BYPASSRLS` disabled. After migrations are applied, grant only the operations needed by authentication and account memory (adjust the role name to your deployment role):

```sql
GRANT USAGE ON SCHEMA public TO orion_runtime;
GRANT SELECT, INSERT, UPDATE ON orion_users TO orion_runtime;
GRANT SELECT, INSERT ON orion_tenants TO orion_runtime;
GRANT SELECT, INSERT ON orion_tenant_memberships TO orion_runtime;
GRANT SELECT, INSERT, UPDATE ON orion_auth_sessions TO orion_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON orion_memory_sync_preferences TO orion_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE
  ON orion_user_memories TO orion_runtime;
GRANT SELECT ON orion_schema_migrations TO orion_runtime;
```

The memory integration test runs against a separate `orion_runtime` login in disposable CI, not the schema-owner account. It verifies that two accounts cannot read one another's memories, a mismatched user/tenant pair returns no rows, and revoking sync deletes only the requesting account's cloud copy. Never reuse the CI password in a deployed environment.
\n## Current Vercel provisioning checkpoint (2026-12-12)\n\nThe Vercel team has a Neon marketplace integration configuration on the free plan, but the configuration currently reports an empty selected-project list. The integration is therefore not evidence that an ORION PostgreSQL database has been provisioned and connected. The project has Neon-generated environment-variable entries, but secret values are intentionally not inspected in this audit. Do not assume a usable `DATABASE_URL` until the Neon project is attached and a connection test succeeds.\n\n`ORION_MIGRATION_DATABASE_SSL=require` is present for production. A separate `ORION_MIGRATION_DATABASE_URL` is still required for the privileged migration role; it must not be replaced by the application's least-privilege `DATABASE_URL`.\n\n### Exact GitHub OAuth callback\n\nRegister this exact callback URL in the GitHub OAuth App and set the same value as `ORION_GITHUB_OAUTH_REDIRECT_URI`:\n\n`https://dharm-ai.vercel.app/api/auth/github/callback`\n\nThe production Vercel project currently has entries for `ORION_GITHUB_OAUTH_CLIENT_ID`, `ORION_GITHUB_OAUTH_CLIENT_SECRET`, `ORION_AUTH_SESSION_SECRET`, `ORION_BOOTSTRAP_GITHUB_USER_ID`, and `ORION_GITHUB_OAUTH_REDIRECT_URI`. Their secret contents were not read or exposed in this audit. A live OAuth test is the only reliable way to confirm the values are valid.\n\n### Final live acceptance test\n\n1. Attach a Neon PostgreSQL project to the `dharm-ai` Vercel project and verify the generated connection string is reachable over TLS.\n2. Create separate migration-owner and runtime roles. The runtime role must be `NOSUPERUSER NOBYPASSRLS`; grant only the table privileges required by the auth, tenant, remote-browser and memory stores.\n3. Set `DATABASE_URL`, `DATABASE_SSL=require`, `ORION_MIGRATION_DATABASE_URL`, and `ORION_MIGRATION_DATABASE_SSL=require` in the correct Vercel environments.\n4. Apply migrations 001–003 using the migration-owner connection; verify the migration ledger records all three.\n5. Register the exact OAuth callback above, set valid OAuth client ID/secret and a random 32+ character session secret, and set the bootstrap GitHub numeric ID only for the intended owner account.\n6. Redeploy a preview, sign in with GitHub, verify `/api/auth/session`, enable account sync explicitly, create a test memory, sign in from a second browser/device, verify the same memory is visible, then disable sync and verify the cloud copy is deleted while local notes remain.\n7. Verify another GitHub account cannot read the first account's session, tenant or memory rows. Only after all checks pass should production rollout be considered.\n\nDo not paste OAuth secrets, database URLs, passwords or session secrets into chat or commit them to Git.\n## Automated production readiness verifier\n\nBefore enabling account sync, configure the production runtime and migration URLs/roles and run:\n\n`npm run db:check`\n\nThis read-only command checks OAuth environment presence without printing secret values, TLS on both database connections, distinct runtime/migration role names, non-superuser runtime permissions, disabled BYPASSRLS, runtime ownership of protected RLS tables, migrations 001–003, and the minimum auth/memory table grants. It does not create a database, change roles, apply migrations, or modify user data.\n\nProduction migration execution is now stricter: `npm run db:migrate` refuses to fall back to `DATABASE_URL` when `NODE_ENV=production`; it requires the separate `ORION_MIGRATION_DATABASE_URL` and TLS. The fallback to `DATABASE_URL` remains limited to local/disposable CI environments.\n\n### Configuration actions already applied\n\n- Vercel `DATABASE_SSL=require` is set for preview and production.\n- Vercel `ORION_MIGRATION_DATABASE_SSL=require` is set for preview and production.\n- Production `ORION_GITHUB_OAUTH_REDIRECT_URI` is set to the exact callback above.\n- Production `ORION_BOOTSTRAP_GITHUB_USER_ID` is set to the linked GitHub repository owner's numeric account ID so that only that account receives the bootstrap owner role.\n\nThese environment changes do not themselves deploy the project. OAuth client ID/secret and session-secret contents were not read or printed. The Vercel integration configuration metadata returned an empty selected-project list even though the Vercel dashboard and generated environment-variable entries show the Neon resource connected to `dharm-ai`. Treat the dashboard connection and generated variables as evidence of installation, but verify the actual database connection with a successful SQL query. `ORION_MIGRATION_DATABASE_URL` is not present, so the separate migration-owner role/connection must still be provisioned before migrations can run.\n