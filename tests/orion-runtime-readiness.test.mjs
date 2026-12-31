import test from "node:test";
import assert from "node:assert/strict";
import {
  ORION_ACCOUNT_TABLE_PRIVILEGES,
  ORION_RLS_TABLES,
  ORION_REQUIRED_MIGRATIONS,
  ORION_REQUIRED_RUNTIME_PRIVILEGES,
  inspectOrionDatabaseReadiness,
  inspectOrionRuntimeEnvironment,
} from "../lib/orion-runtime-readiness.mjs";

const validEnv = {
  DATABASE_URL: "postgres://orion_app:runtime-password@db.example.test/orion",
  DATABASE_SSL: "require",
  ORION_MIGRATION_DATABASE_URL: "postgres://orion_migrator:migration-password@db.example.test/orion",
  ORION_MIGRATION_DATABASE_SSL: "require",
  ORION_GITHUB_OAUTH_CLIENT_ID: "oauth-client-id",
  ORION_GITHUB_OAUTH_CLIENT_SECRET: "oauth-client-secret",
  ORION_GITHUB_OAUTH_REDIRECT_URI: "https://dharm-ai.vercel.app/api/auth/github/callback",
  ORION_AUTH_SESSION_SECRET: "a".repeat(48),
  ORION_BOOTSTRAP_GITHUB_USER_ID: "335892984",
};

function safeSnapshot() {
  return {
    runtimeRole: { name: "orion_app", isSuperuser: false, bypassRls: false },
    migrationRole: { name: "orion_migrator", exists: true, isSuperuser: false },
    runtimeSsl: true,
    runtimeSchemaUsage: true,
    migrationSsl: true,
    tables: ORION_RLS_TABLES.map(name => ({
      name, rlsEnabled: true, runtimeRoleOwnsTable: false,
    })),
    migrations: [...ORION_REQUIRED_MIGRATIONS],
    privileges: {
      orion_security_audit_events: ["SELECT", "INSERT"],
      orion_schema_migrations: ["SELECT"],
      ...Object.fromEntries(
      Object.entries(ORION_ACCOUNT_TABLE_PRIVILEGES).map(([table, privileges]) => [table, [...privileges]]),
      ),
    },
  };
}

test("accepts separate TLS runtime and migration roles with complete OAuth configuration", () => {
  const result = inspectOrionRuntimeEnvironment(validEnv);
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings, []);
});

test("reports missing environment variable names without echoing secret values", () => {
  const result = inspectOrionRuntimeEnvironment({});
  assert.ok(result.errors.some(issue => issue.includes("DATABASE_URL")));
  assert.ok(result.errors.some(issue => issue.includes("ORION_GITHUB_OAUTH_CLIENT_SECRET")));
  assert.ok(!result.errors.join(" ").includes("oauth-client-secret"));
});

test("rejects insecure or incorrect OAuth callback configuration", () => {
  const result = inspectOrionRuntimeEnvironment({
    ...validEnv,
    ORION_GITHUB_OAUTH_REDIRECT_URI: "http://dharm-ai.vercel.app/wrong-path",
  });
  assert.ok(result.errors.some(issue => issue.includes("must use HTTPS")));
  assert.ok(result.errors.some(issue => issue.includes("callback")));
});

test("warns when bootstrap owner identity is not configured", () => {
  const { ORION_BOOTSTRAP_GITHUB_USER_ID, ...env } = validEnv;
  const result = inspectOrionRuntimeEnvironment(env);
  assert.deepEqual(result.errors, []);
  assert.ok(result.warnings.some(issue => issue.includes("owner role")));
});

test("requires runtime read access to the migration ledger queried by db:check", () => {
  assert.deepEqual(ORION_ACCOUNT_TABLE_PRIVILEGES.orion_schema_migrations, ["SELECT"]);
});

test("includes append-only audit history in tenant-isolated RLS checks", () => {
  assert.ok(ORION_RLS_TABLES.includes("orion_security_audit_events"));
});

test("requires append-only audit log read and append grants", () => {
  assert.deepEqual(ORION_REQUIRED_RUNTIME_PRIVILEGES.orion_security_audit_events, ["SELECT", "INSERT"]);
  const snapshot = safeSnapshot();
  snapshot.privileges.orion_security_audit_events = ["SELECT"];
  const result = inspectOrionDatabaseReadiness(snapshot);
  assert.ok(result.errors.some(issue => issue.includes("lacks INSERT on orion_security_audit_events")));
});

test("accepts a least-privilege live runtime with all migrations and grants", () => {
  assert.deepEqual(inspectOrionDatabaseReadiness(safeSnapshot()).errors, []);
});

test("rejects superuser, BYPASSRLS, owner-owned RLS tables and missing TLS", () => {
  const snapshot = safeSnapshot();
  snapshot.runtimeRole.isSuperuser = true;
  snapshot.runtimeRole.bypassRls = true;
  snapshot.runtimeSsl = false;
  snapshot.tables[0].runtimeRoleOwnsTable = true;
  const result = inspectOrionDatabaseReadiness(snapshot);
  assert.ok(result.errors.some(issue => issue.includes("superuser")));
  assert.ok(result.errors.some(issue => issue.includes("BYPASSRLS")));
  assert.ok(result.errors.some(issue => issue.includes("TLS")));
  assert.ok(result.errors.some(issue => issue.includes("must not own RLS table")));
});

test("rejects runtime mutation privileges on audit history and migration ledger", () => {
  const snapshot = safeSnapshot();
  snapshot.privileges.orion_security_audit_events.push("UPDATE", "DELETE");
  snapshot.privileges.orion_schema_migrations.push("INSERT");
  const result = inspectOrionDatabaseReadiness(snapshot);
  assert.ok(result.errors.some(issue => issue.includes("forbidden UPDATE on orion_security_audit_events")));
  assert.ok(result.errors.some(issue => issue.includes("forbidden DELETE on orion_security_audit_events")));
  assert.ok(result.errors.some(issue => issue.includes("forbidden INSERT on orion_schema_migrations")));
});

test("rejects incomplete migrations and missing runtime table grants", () => {
  const snapshot = safeSnapshot();
  snapshot.migrations = snapshot.migrations.slice(0, 2);
  snapshot.privileges.orion_user_memories = ["SELECT"];
  const result = inspectOrionDatabaseReadiness(snapshot);
  assert.ok(result.errors.some(issue => issue.includes("003_orion_account_memory.sql")));
  assert.ok(result.errors.some(issue => issue.includes("INSERT on orion_user_memories")));
  assert.ok(result.errors.some(issue => issue.includes("DELETE on orion_user_memories")));
});
