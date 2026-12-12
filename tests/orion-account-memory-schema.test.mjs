import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sql = await readFile(new URL("../db/migrations/003_orion_account_memory.sql", import.meta.url), "utf8");

test("account memory is scoped to an authenticated user and tenant", () => {
  assert.match(sql, /user_id uuid NOT NULL REFERENCES orion_users/);
  assert.match(sql, /tenant_id text NOT NULL REFERENCES orion_tenants/);
  assert.match(sql, /ALTER TABLE orion_user_memories ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /user_id::text = current_setting\('orion\.user_id', true\)/);
  assert.match(sql, /tenant_id = current_setting\('orion\.tenant_id', true\)/);
});

test("cloud memory requires explicit consent and supports revocation", () => {
  assert.match(sql, /CREATE TABLE IF NOT EXISTS orion_memory_sync_preferences/);
  assert.match(sql, /enabled boolean NOT NULL DEFAULT false/);
  assert.match(sql, /granted_at timestamptz/);
  assert.match(sql, /revoked_at timestamptz/);
  assert.match(sql, /ALTER TABLE orion_memory_sync_preferences ENABLE ROW LEVEL SECURITY/);
});

test("memory limits are enforced in the database", () => {
  assert.match(sql, /content varchar\(300\)/);
  assert.match(sql, /cardinality\(tags\) <= 8/);
  assert.match(sql, /category IN \('preference','project','workflow','personal','other'\)/);
});
