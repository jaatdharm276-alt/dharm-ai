import { Pool } from "pg";
import {
  ORION_FORBIDDEN_TABLE_PRIVILEGES,
  ORION_FORCE_RLS_TABLES,
  ORION_RLS_TABLES,
  ORION_REQUIRED_RUNTIME_PRIVILEGES,
  inspectOrionDatabaseReadiness,
  inspectOrionRuntimeEnvironment,
} from "../lib/orion-runtime-readiness.mjs";

const envResult = inspectOrionRuntimeEnvironment(process.env);
if (envResult.errors.length) {
  process.stderr.write("ORION runtime environment is not ready:\n");
  for (const issue of envResult.errors) process.stderr.write("- " + issue + "\n");
  process.exit(1);
}
for (const warning of envResult.warnings) process.stdout.write("WARNING: " + warning + "\n");

const ssl = { rejectUnauthorized: true };
const runtimePool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl,
  max: 1,
  connectionTimeoutMillis: 7000,
  query_timeout: 8000,
  statement_timeout: 8000,
  application_name: "orion-runtime-readiness",
});
const migrationPool = new Pool({
  connectionString: process.env.ORION_MIGRATION_DATABASE_URL,
  ssl,
  max: 1,
  connectionTimeoutMillis: 7000,
  query_timeout: 8000,
  statement_timeout: 8000,
  application_name: "orion-migration-readiness",
});

async function inspectConnection(pool) {
  const client = await pool.connect();
  try {
    const [identity, role, tls, schema] = await Promise.all([
      client.query("SELECT current_user AS name, current_database() AS database"),
      client.query("SELECT rolsuper AS is_superuser, rolbypassrls AS bypass_rls FROM pg_roles WHERE rolname=current_user"),
      client.query("SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()"),
      client.query("SELECT has_schema_privilege(current_user, 'public', 'USAGE') AS schema_usage"),
    ]);
    return {
      name: identity.rows[0]?.name || "",
      database: identity.rows[0]?.database || "",
      isSuperuser: role.rows[0]?.is_superuser === true,
      bypassRls: role.rows[0]?.bypass_rls === true,
      ssl: tls.rows[0]?.ssl === true,
      schemaUsage: schema.rows[0]?.schema_usage === true,
    };
  } finally {
    client.release();
  }
}

let snapshot;
try {
  const [runtime, migration] = await Promise.all([
    inspectConnection(runtimePool),
    inspectConnection(migrationPool),
  ]);
  const client = await runtimePool.connect();
  try {
    const tableRows = await client.query(
      `SELECT c.relname AS name, c.relrowsecurity AS rls_enabled,
        c.relforcerowsecurity AS rls_forced,
        pg_has_role(current_user, c.relowner, 'MEMBER') AS runtime_role_owns_table
       FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname='public' AND c.relkind='r' AND c.relname = ANY($1::text[])`,
      [ORION_RLS_TABLES],
    );
    const triggerRows = await client.query(
      `SELECT t.tgname AS name
       FROM pg_trigger t
       JOIN pg_class c ON c.oid=t.tgrelid
       JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname='public' AND c.relname='dharm_agent_runs' AND NOT t.tgisinternal`,
    );
    const migrationRows = await client.query(
      "SELECT migration_name FROM orion_schema_migrations WHERE migration_name = ANY($1::text[])",
      [[
        "001_orion_remote_browser_control_plane.sql",
        "002_orion_auth_sessions.sql",
        "003_orion_account_memory.sql",
        "004_dharm_knowledge_foundation.sql",
        "005_dharm_semantic_retrieval.sql",
        "006_orion_runtime_privilege_hardening.sql",
        "007_dharm_agent_runs.sql",
      ]],
    );
    const semantic = await client.query(
      `SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname='vector') AS vector_extension,
        EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public'
          AND table_name='dharm_knowledge_chunks' AND column_name='embedding'
          AND udt_name='vector') AS semantic_embedding_column`,
    );
    const privileges = {};
    for (const [table, required] of Object.entries(ORION_REQUIRED_RUNTIME_PRIVILEGES)) {
      privileges[table] = [];
      for (const privilege of required) {
        const result = await client.query(
          "SELECT has_table_privilege(current_user, $1, $2) AS allowed",
          ["public." + table, privilege],
        );
        if (result.rows[0]?.allowed === true) privileges[table].push(privilege);
      }
    }
    for (const [table, forbidden] of Object.entries(ORION_FORBIDDEN_TABLE_PRIVILEGES)) {
      privileges[table] ||= [];
      for (const privilege of forbidden) {
        // Knowledge chunks intentionally allow column-scoped embedding UPDATE only.
        // Column-level grants are forbidden on the append-only audit log and migration ledger.
        const columnScoped = ["orion_security_audit_events", "orion_schema_migrations", "dharm_agent_run_events"].includes(table)
          && ["INSERT", "UPDATE", "REFERENCES"].includes(privilege);
        const result = await client.query(
          columnScoped
            ? "SELECT (has_table_privilege(current_user, $1, $2) OR has_any_column_privilege(current_user, $1, $2)) AS allowed"
            : "SELECT has_table_privilege(current_user, $1, $2) AS allowed",
          ["public." + table, privilege],
        );
        if (result.rows[0]?.allowed === true) privileges[table].push(privilege);
      }
    }
    snapshot = {
      runtimeRole: runtime,
      migrationRole: { ...migration, exists: Boolean(migration.name) },
      runtimeSsl: runtime.ssl,
      runtimeSchemaUsage: runtime.schemaUsage,
      migrationSsl: migration.ssl,
      tables: tableRows.rows.map(row => ({
        name: row.name,
        rlsEnabled: row.rls_enabled === true,
        forceRlsEnabled: row.rls_forced === true,
        runtimeRoleOwnsTable: row.runtime_role_owns_table === true,
      })),
      migrations: migrationRows.rows.map(row => row.migration_name),
      triggers: triggerRows.rows.map(row => row.name),
      vectorExtension: semantic.rows[0]?.vector_extension === true,
      semanticEmbeddingColumn: semantic.rows[0]?.semantic_embedding_column === true,
      privileges,
    };
  } finally {
    client.release();
  }
} catch {
  process.stderr.write("ORION database readiness check could not connect or inspect the configured databases. No credentials or connection details were logged.\n");
  process.exitCode = 1;
} finally {
  await Promise.all([runtimePool.end(), migrationPool.end()]);
}

if (snapshot) {
  const result = inspectOrionDatabaseReadiness(snapshot);
  if (result.errors.length) {
    process.stderr.write("ORION database runtime is not ready:\n");
    for (const issue of result.errors) process.stderr.write("- " + issue + "\n");
    process.exitCode = 1;
  } else {
    process.stdout.write("PASS: TLS enabled on runtime and migration connections.\n");
    process.stdout.write("PASS: runtime role is non-superuser, has BYPASSRLS disabled, and does not own RLS tables.\n");
    process.stdout.write("PASS: required migrations 001–007 are applied.\n");
    process.stdout.write("PASS: Agent run identity and retry lineage are protected by an immutable trigger.\\n");
    process.stdout.write("PASS: required account, auth, knowledge and Agent-run grants are present; lifecycle events, audit history and migration ledger are protected from runtime mutation.\n");
    process.stdout.write("ORION production runtime readiness checks passed.\n");
  }
}
