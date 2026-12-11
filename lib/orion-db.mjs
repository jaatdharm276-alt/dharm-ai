import { Pool } from "pg";

let pool;

export function getDatabaseSslMode(env = process.env) {
  const sslMode = (env.DATABASE_SSL?.trim().toLowerCase() || (env.NODE_ENV === "production" ? "require" : ""));
  if (sslMode && sslMode !== "require" && sslMode !== "disable") {
    throw new Error("DATABASE_SSL must be either require or disable.");
  }
  if (env.NODE_ENV === "production" && sslMode !== "require") {
    throw new Error("Production PostgreSQL connections must enable TLS with DATABASE_SSL=require.");
  }
  return sslMode;
}

export function getOrionDatabase() {
  if (pool) return pool;
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) throw new Error("DATABASE_URL is not configured.");
  const sslMode = getDatabaseSslMode();
  pool = new Pool({
    connectionString,
    ssl: sslMode === "require" ? { rejectUnauthorized: true } : false,
    max: 5,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 10000,
    query_timeout: 8000,
    statement_timeout: 8000,
    application_name: "orion-ai",
  });
  pool.on("error", error => {
    // Do not log connection strings, SQL values, or credentials.
    console.error("[orion-db-pool]", { name: error?.name || "Error", message: "Idle PostgreSQL client error" });
  });
  return pool;
}
