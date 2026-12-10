import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sql = await readFile(new URL("../db/migrations/002_orion_auth_sessions.sql", import.meta.url), "utf8");

test("auth sessions store only token hashes and expire/revoke", () => {
  assert.match(sql, /token_hash char\(64\) NOT NULL UNIQUE/);
  assert.match(sql, /expires_at timestamptz NOT NULL/);
  assert.match(sql, /revoked_at timestamptz/);
  assert.match(sql, /CHECK \(expires_at > created_at\)/);
});

test("auth sessions are protected by user-scoped RLS", () => {
  assert.match(sql, /ALTER TABLE orion_auth_sessions ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /user_id::text = current_setting\('orion\.user_id', true\)/);
});
