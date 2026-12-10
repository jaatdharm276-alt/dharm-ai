# ORION Authentication and PostgreSQL Runtime

This is the first-workstream implementation for the remote-browser project. It adds a GitHub OAuth login flow and a PostgreSQL-backed server session. It does not enable browser allocation or implement the Owner Control Room.

## Runtime components

- lib/orion-db.mjs: pooled pg connection using DATABASE_URL; production requires TLS (DATABASE_SSL=require), bounded pool and query timeouts.
- lib/orion-auth.mjs: GitHub OAuth state protection, code exchange, verified GitHub user lookup, random opaque session token, SHA-256 token hash, and HttpOnly cookie helpers.
- app/api/auth/github: login redirect and callback.
- app/api/auth/session: no-store login status.
- app/api/auth/logout: same-origin logout with server-side session revocation.
- lib/orion-auth-identity.mjs: maps the session token to the internal ORION user UUID.
- lib/orion-postgres-remote-browser-store.mjs: provisions a per-user tenant and persists/revokes login sessions.
- db/migrations/002_orion_auth_sessions.sql: durable token-hash session table with row-level security.

## Required server environment

Set these values in the deployment environment, never in NEXT_PUBLIC_* variables:

- DATABASE_URL: PostgreSQL connection string.
- DATABASE_SSL=require: required in production.
- ORION_GITHUB_OAUTH_CLIENT_ID: GitHub OAuth App client ID.
- ORION_GITHUB_OAUTH_CLIENT_SECRET: GitHub OAuth App secret.
- ORION_GITHUB_OAUTH_REDIRECT_URI: exact callback URL, e.g. https://YOUR_DOMAIN/api/auth/github/callback.
- ORION_AUTH_SESSION_SECRET: cryptographically random secret with at least 32 characters.
- ORION_BOOTSTRAP_GITHUB_USER_ID: optional numeric GitHub user ID assigned owner role in that user's own workspace. Other first-time users receive member.

## Database rollout

1. Provision a dedicated PostgreSQL database with TLS.
2. Apply migrations in order: 001_orion_remote_browser_control_plane.sql, then 002_orion_auth_sessions.sql.
3. Create separate migration-owner and runtime roles. The runtime role must not be superuser and must not have BYPASSRLS; grant only required table operations. Keep owner-policy writes restricted to a later owner-only control-plane implementation.
4. Configure GitHub OAuth App callback URL exactly as ORION_GITHUB_OAUTH_REDIRECT_URI.
5. Set the environment variables and verify /api/auth/github, /api/auth/session, and /api/auth/logout.
6. Confirm a session row stores only the SHA-256 token hash, not the browser token.

## Migration runner and runtime wiring\n\nUse `npm run db:migrate` after DATABASE_URL and DATABASE_SSL are configured to apply numbered migrations in order. The login callback provisions a personal tenant and active membership from the verified GitHub user ID. The optional ORION_BOOTSTRAP_GITHUB_USER_ID assigns the owner role only to that exact GitHub account. The auth identity resolver maps the opaque session cookie to the internal database UUID, then resolves the active tenant membership; request-supplied user or tenant IDs are not used.\n\n## Current release gate

The OAuth and PostgreSQL runtime code is implemented but external credentials/accounts are not connected in this repository session. No production database has been provisioned, no OAuth App credentials have been supplied, and no live login has been completed. Keep the feature fail-closed until those values are configured and tested. This does not authorize spending, merge, deployment, or the next Owner Control Room workstream.
