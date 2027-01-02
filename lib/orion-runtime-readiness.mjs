export const ORION_ACCOUNT_TABLE_PRIVILEGES = Object.freeze({
  orion_users: ["SELECT", "INSERT", "UPDATE"],
  orion_tenants: ["SELECT", "INSERT"],
  orion_tenant_memberships: ["SELECT", "INSERT"],
  orion_auth_sessions: ["SELECT", "INSERT", "UPDATE"],
  orion_memory_sync_preferences: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  orion_user_memories: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  dharm_knowledge_documents: ["SELECT", "INSERT", "UPDATE"],
  dharm_knowledge_chunks: ["SELECT", "INSERT"],
  dharm_agent_runs: ["SELECT", "INSERT", "UPDATE"],
  dharm_agent_run_events: ["SELECT", "INSERT"],
  orion_schema_migrations: ["SELECT"],
});

export const ORION_REQUIRED_RUNTIME_PRIVILEGES = Object.freeze({
  ...ORION_ACCOUNT_TABLE_PRIVILEGES,
  orion_security_audit_events: ["SELECT", "INSERT"],
});

export const ORION_FORBIDDEN_TABLE_PRIVILEGES = Object.freeze({
  dharm_knowledge_documents: ["DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"],
  dharm_knowledge_chunks: ["UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"],
  dharm_agent_runs: ["DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"],
  dharm_agent_run_events: ["UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER"],
  orion_security_audit_events: ["UPDATE", "DELETE"],
  orion_schema_migrations: ["INSERT", "UPDATE", "DELETE"],
});

export const ORION_RLS_TABLES = Object.freeze([
  "orion_tenant_memberships",
  "orion_auth_sessions",
  "orion_memory_sync_preferences",
  "orion_user_memories",
  "dharm_knowledge_documents",
  "dharm_knowledge_chunks",
  "dharm_agent_runs",
  "dharm_agent_run_events",
  "orion_security_audit_events",
]);

export const ORION_FORCE_RLS_TABLES = Object.freeze([
  "dharm_knowledge_documents",
  "dharm_knowledge_chunks",
  "dharm_agent_runs",
  "dharm_agent_run_events",
  "orion_security_audit_events",
]);

export const ORION_REQUIRED_TRIGGERS = Object.freeze(["dharm_agent_runs_immutable_fields"]);

export const ORION_REQUIRED_MIGRATIONS = Object.freeze([
  "001_orion_remote_browser_control_plane.sql",
  "002_orion_auth_sessions.sql",
  "003_orion_account_memory.sql",
  "004_dharm_knowledge_foundation.sql",
  "005_dharm_semantic_retrieval.sql",
  "006_orion_runtime_privilege_hardening.sql",
  "007_dharm_agent_runs.sql",
]);

export function inspectOrionRuntimeEnvironment(env = process.env) {
  const errors = [];
  const required = [
    "DATABASE_URL",
    "ORION_MIGRATION_DATABASE_URL",
    "ORION_GITHUB_OAUTH_CLIENT_ID",
    "ORION_GITHUB_OAUTH_CLIENT_SECRET",
    "ORION_GITHUB_OAUTH_REDIRECT_URI",
    "ORION_AUTH_SESSION_SECRET",
  ];
  for (const key of required) {
    if (typeof env[key] !== "string" || !env[key].trim()) errors.push(key + " is missing");
  }
  if (env.DATABASE_SSL !== "require") errors.push("DATABASE_SSL must be require");
  if (env.ORION_MIGRATION_DATABASE_SSL !== "require") errors.push("ORION_MIGRATION_DATABASE_SSL must be require");
  if (typeof env.ORION_AUTH_SESSION_SECRET === "string" && env.ORION_AUTH_SESSION_SECRET.length < 32) {
    errors.push("ORION_AUTH_SESSION_SECRET must contain at least 32 characters");
  }
  let runtimeUrl;
  let migrationUrl;
  try { runtimeUrl = new URL(env.DATABASE_URL); } catch {}
  try { migrationUrl = new URL(env.ORION_MIGRATION_DATABASE_URL); } catch {}
  if (env.DATABASE_URL && !runtimeUrl) errors.push("DATABASE_URL is not a valid URL");
  if (env.ORION_MIGRATION_DATABASE_URL && !migrationUrl) errors.push("ORION_MIGRATION_DATABASE_URL is not a valid URL");
  if (runtimeUrl && migrationUrl && runtimeUrl.username === migrationUrl.username) {
    errors.push("Runtime and migration database roles must be different");
  }
  try {
    const redirect = new URL(env.ORION_GITHUB_OAUTH_REDIRECT_URI);
    if (redirect.protocol !== "https:") errors.push("ORION_GITHUB_OAUTH_REDIRECT_URI must use HTTPS");
    if (redirect.pathname !== "/api/auth/github/callback") errors.push("OAuth redirect URI must use /api/auth/github/callback");
  } catch {
    if (env.ORION_GITHUB_OAUTH_REDIRECT_URI) errors.push("ORION_GITHUB_OAUTH_REDIRECT_URI is not a valid URL");
  }
  if (env.ORION_BOOTSTRAP_GITHUB_USER_ID && !/^\d+$/.test(env.ORION_BOOTSTRAP_GITHUB_USER_ID)) {
    errors.push("ORION_BOOTSTRAP_GITHUB_USER_ID must be a numeric GitHub user ID");
  }
  const warnings = [];
  if (!env.ORION_BOOTSTRAP_GITHUB_USER_ID) warnings.push("ORION_BOOTSTRAP_GITHUB_USER_ID is unset; first-time accounts will not receive bootstrap owner role");
  return { errors, warnings };
}

export function inspectOrionDatabaseReadiness(snapshot) {
  const errors = [];
  if (snapshot?.vectorExtension !== true) errors.push("PostgreSQL vector extension is not installed");
  if (snapshot?.semanticEmbeddingColumn !== true) errors.push("Knowledge chunk embedding column is missing");
  if (snapshot?.runtimeRole?.isSuperuser) errors.push("Runtime database role must not be a superuser");
  if (snapshot?.runtimeRole?.bypassRls) errors.push("Runtime database role must have BYPASSRLS disabled");
  if (snapshot?.runtimeSsl !== true) errors.push("Runtime database connection is not using TLS");
  if (snapshot?.runtimeSchemaUsage !== true) errors.push("Runtime role lacks USAGE on the public schema");
  if (snapshot?.migrationSsl !== true) errors.push("Migration database connection is not using TLS");
  if (!snapshot?.migrationRole?.exists) errors.push("Migration database role could not be verified");
  if (snapshot?.migrationRole?.isSuperuser) errors.push("Migration database role must not be a superuser");
  if (snapshot?.runtimeRole?.name && snapshot?.migrationRole?.name &&
      snapshot.runtimeRole.name === snapshot.migrationRole.name) {
    errors.push("Runtime and migration database roles are identical");
  }
  const tables = new Map((snapshot?.tables || []).map(table => [table.name, table]));
  for (const name of ORION_RLS_TABLES) {
    const table = tables.get(name);
    if (!table) errors.push(name + " table is missing");
    else {
      if (!table.rlsEnabled) errors.push(name + " must have row-level security enabled");
      if (table.runtimeRoleOwnsTable) errors.push("Runtime role must not own RLS table " + name);
    }
  }
  for (const name of ORION_FORCE_RLS_TABLES) {
    const table = tables.get(name);
    if (table && !table.forceRlsEnabled) errors.push(name + " must have FORCE ROW LEVEL SECURITY enabled");
  }
  const triggers = new Set(snapshot?.triggers || []);
  for (const name of ORION_REQUIRED_TRIGGERS) {
    if (!triggers.has(name)) errors.push("Required database trigger is missing: " + name);
  }
  const migrations = new Set(snapshot?.migrations || []);
  for (const name of ORION_REQUIRED_MIGRATIONS) {
    if (!migrations.has(name)) errors.push("Migration not applied: " + name);
  }
  for (const [table, privileges] of Object.entries(ORION_REQUIRED_RUNTIME_PRIVILEGES)) {
    const actual = new Set(snapshot?.privileges?.[table] || []);
    for (const privilege of privileges) {
      if (!actual.has(privilege)) errors.push("Runtime role lacks " + privilege + " on " + table);
    }
  }
  for (const [table, privileges] of Object.entries(ORION_FORBIDDEN_TABLE_PRIVILEGES)) {
    const actual = new Set(snapshot?.privileges?.[table] || []);
    for (const privilege of privileges) {
      if (actual.has(privilege)) errors.push("Runtime role has forbidden " + privilege + " on " + table);
    }
  }
  return { errors };
}
