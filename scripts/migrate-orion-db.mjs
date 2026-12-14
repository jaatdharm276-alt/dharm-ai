import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";

// Keep the privileged migration credential separate from the least-privilege
// application credential. DATABASE_URL is the explicit fallback for local
// disposable environments; production should set ORION_MIGRATION_DATABASE_URL.
const isProduction = process.env.NODE_ENV === "production";
const migrationUrl = process.env.ORION_MIGRATION_DATABASE_URL?.trim();
const runtimeUrl = process.env.DATABASE_URL?.trim();
const connectionString = (migrationUrl || (!isProduction ? runtimeUrl : ""))?.trim();
if (!connectionString) {
  throw new Error(isProduction
    ? "ORION_MIGRATION_DATABASE_URL is required in production; DATABASE_URL is runtime-only."
    : "ORION_MIGRATION_DATABASE_URL (or DATABASE_URL for local/disposable CI) is required.");
}
if (isProduction && runtimeUrl) {
  try {
    if (new URL(connectionString).username === new URL(runtimeUrl).username) {
      throw new Error("Production migration and runtime database roles must be different.");
    }
  } catch (error) {
    if (error?.message?.includes("roles must be different")) throw error;
    throw new Error("Production database URLs must be valid PostgreSQL URLs.");
  }
}
const sslMode = (process.env.ORION_MIGRATION_DATABASE_SSL || process.env.DATABASE_SSL || "").trim().toLowerCase();
if (process.env.NODE_ENV === "production" && sslMode !== "require") {
  throw new Error("Production migrations require ORION_MIGRATION_DATABASE_SSL=require.");
}
if (sslMode && sslMode !== "require" && sslMode !== "disable") {
  throw new Error("Migration SSL mode must be either require or disable.");
}
const pool = new Pool({
  connectionString,
  ssl: sslMode === "require" ? { rejectUnauthorized: true } : false,
  max: 1,
  connectionTimeoutMillis: 5000,
  query_timeout: 15000,
  statement_timeout: 15000,
  application_name: "orion-migrations",
});
const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(here, "../db/migrations");
const client = await pool.connect();
let locked = false;
try {
  await client.query("SELECT pg_advisory_lock($1)", [741920261210]);
  locked = true;
  await client.query(`CREATE TABLE IF NOT EXISTS orion_schema_migrations (
    migration_name text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  const files = (await readdir(migrationsDir))
    .filter(name => /^\d{3}_[a-z0-9_-]+\.sql$/i.test(name))
    .sort();
  if (!files.length) throw new Error("No ORION SQL migrations were found.");
  for (const name of files) {
    const existing = await client.query(
      "SELECT 1 FROM orion_schema_migrations WHERE migration_name=$1",
      [name],
    );
    if (existing.rowCount) continue;
    const sql = await readFile(path.join(migrationsDir, name), "utf8");
    await client.query(sql);
    await client.query(
      "INSERT INTO orion_schema_migrations (migration_name) VALUES ($1)",
      [name],
    );
    process.stdout.write("Applied " + name + "\n");
  }
} catch (error) {
  try { await client.query("ROLLBACK"); } catch {}
  process.stderr.write("ORION migration failed: " + String(error?.message || "unknown error") + "\n");
  process.exitCode = 1;
} finally {
  if (locked) {
    try { await client.query("SELECT pg_advisory_unlock($1)", [741920261210]); } catch {}
  }
  client.release();
  await pool.end();
}
