import test from "node:test";
import assert from "node:assert/strict";
import {
  ORION_ACCOUNT_TABLE_PRIVILEGES,
  ORION_FORBIDDEN_TABLE_PRIVILEGES,
  ORION_FORCE_RLS_TABLES,
  ORION_RLS_TABLES,
  ORION_REQUIRED_MIGRATIONS,
  ORION_REQUIRED_TRIGGERS,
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
    vectorExtension: true,
    semanticEmbeddingColumn: true,
    runtimeSchemaUsage: true,
    migrationSsl: true,
    tables: ORION_RLS_TABLES.map(name => ({
      name, rlsEnabled: true, forceRlsEnabled: ORION_FORCE_RLS_TABLES.includes(name), runtimeRoleOwnsTable: false,
    })),
    migrations: [...ORION_REQUIRED_MIGRATIONS],
    triggers: [...ORION_REQUIRED_TRIGGERS],
    privileges: Object.fromEntries(
      Object.entries(ORION_REQUIRED_RUNTIME_PRIVILEGES).map(([table, privileges]) => [table, [...privileges]]),
    ),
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

test("requires FORCE RLS on knowledge and append-only audit tables", () => {
  assert.ok(ORION_FORCE_RLS_TABLES.includes("orion_security_audit_events"));
  const snapshot = safeSnapshot();
  snapshot.tables.find(table => table.name === "orion_security_audit_events").forceRlsEnabled = false;
  const result = inspectOrionDatabaseReadiness(snapshot);
  assert.ok(result.errors.some(issue => issue.includes("orion_security_audit_events must have FORCE ROW LEVEL SECURITY enabled")));
});

test("requires read and append privileges for audit events", () => {
  const snapshot = safeSnapshot();
  snapshot.privileges.orion_security_audit_events = ["SELECT"];
  const result = inspectOrionDatabaseReadiness(snapshot);
  assert.ok(result.errors.some(issue => issue.includes("lacks INSERT on orion_security_audit_events")));
});

test("accepts least-privilege runtime with DHARM knowledge tables, RLS and migration applied", () => {
  assert.deepEqual(inspectOrionDatabaseReadiness(safeSnapshot()).errors, []);
});

test("requires immutable Agent run identity and retry lineage trigger", () => {
  assert.ok(ORION_REQUIRED_TRIGGERS.includes("dharm_agent_runs_immutable_fields"));
  const snapshot = safeSnapshot();
  snapshot.triggers = [];
  const result = inspectOrionDatabaseReadiness(snapshot);
  assert.ok(result.errors.some(issue => issue.includes("Required database trigger is missing: dharm_agent_runs_immutable_fields")));
});

test("rejects missing vector extension and semantic embedding schema", () => {
  const snapshot = safeSnapshot();
  snapshot.vectorExtension = false;
  snapshot.semanticEmbeddingColumn = false;
  const result = inspectOrionDatabaseReadiness(snapshot);
  assert.ok(result.errors.some(issue => issue.includes("vector extension")));
  assert.ok(result.errors.some(issue => issue.includes("embedding column")));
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

test("rejects missing DHARM knowledge migration and runtime grants", () => {
  const snapshot = safeSnapshot();
  snapshot.migrations = snapshot.migrations.filter(name => !name.startsWith("004_"));
  snapshot.privileges.dharm_knowledge_chunks = ["SELECT"];
  const result = inspectOrionDatabaseReadiness(snapshot);
  assert.ok(result.errors.some(issue => issue.includes("004_dharm_knowledge_foundation.sql")));
  assert.ok(result.errors.some(issue => issue.includes("INSERT on dharm_knowledge_chunks")));
});

test("rejects effective column-level audit updates and migration-ledger writes", () => {
  const snapshot = safeSnapshot();
  // The verifier folds table- and column-level effective grants into this list.
  snapshot.privileges.orion_security_audit_events.push("UPDATE");
  snapshot.privileges.orion_schema_migrations.push("INSERT", "UPDATE");
  const result = inspectOrionDatabaseReadiness(snapshot);
  assert.ok(result.errors.some(issue => issue.includes("forbidden UPDATE on orion_security_audit_events")));
  assert.ok(result.errors.some(issue => issue.includes("forbidden INSERT on orion_schema_migrations")));
  assert.ok(result.errors.some(issue => issue.includes("forbidden UPDATE on orion_schema_migrations")));
});

test("rejects audit history mutation and migration ledger writes", () => {
  const snapshot = safeSnapshot();
  snapshot.privileges.orion_security_audit_events.push("UPDATE", "DELETE");
  snapshot.privileges.orion_schema_migrations.push("INSERT", "UPDATE", "DELETE");
  const result = inspectOrionDatabaseReadiness(snapshot);
  assert.ok(result.errors.some(issue => issue.includes("forbidden UPDATE on orion_security_audit_events")));
  assert.ok(result.errors.some(issue => issue.includes("forbidden DELETE on orion_security_audit_events")));
  assert.ok(result.errors.some(issue => issue.includes("forbidden INSERT on orion_schema_migrations")));
  assert.ok(result.errors.some(issue => issue.includes("forbidden UPDATE on orion_schema_migrations")));
  assert.ok(result.errors.some(issue => issue.includes("forbidden DELETE on orion_schema_migrations")));
});

test("requires durable Agent run migration, tenant RLS and least-privilege grants", () => {
  assert.ok(ORION_REQUIRED_MIGRATIONS.includes("007_dharm_agent_runs.sql"));
  assert.ok(ORION_RLS_TABLES.includes("dharm_agent_runs"));
  assert.ok(ORION_RLS_TABLES.includes("dharm_agent_run_events"));
  assert.ok(ORION_FORCE_RLS_TABLES.includes("dharm_agent_runs"));
  const snapshot = safeSnapshot();
  snapshot.migrations = snapshot.migrations.filter(name => name !== "007_dharm_agent_runs.sql");
  snapshot.privileges.dharm_agent_run_events = ["SELECT"];
  snapshot.privileges.dharm_agent_runs.push("DELETE");
  const result = inspectOrionDatabaseReadiness(snapshot);
  assert.ok(result.errors.some(issue => issue.includes("007_dharm_agent_runs.sql")));
  assert.ok(result.errors.some(issue => issue.includes("INSERT on dharm_agent_run_events")));
  assert.ok(result.errors.some(issue => issue.includes("forbidden DELETE on dharm_agent_runs")));
});

test("rejects excess write privileges on knowledge tables", () => {
  const snapshot = safeSnapshot();
  snapshot.privileges.dharm_knowledge_documents.push("DELETE");
  snapshot.privileges.dharm_knowledge_chunks.push("UPDATE");
  const result = inspectOrionDatabaseReadiness(snapshot);
  assert.ok(result.errors.some(issue => issue.includes("forbidden DELETE on dharm_knowledge_documents")));
  assert.ok(result.errors.some(issue => issue.includes("forbidden UPDATE on dharm_knowledge_chunks")));
  assert.deepEqual(ORION_FORBIDDEN_TABLE_PRIVILEGES.dharm_knowledge_chunks, ["UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"]);
});
