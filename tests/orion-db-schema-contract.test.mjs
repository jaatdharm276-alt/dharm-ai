import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sql = await readFile(new URL("../db/migrations/001_orion_remote_browser_control_plane.sql", import.meta.url), "utf8");

test("schema creates the identity, owner, approval, ledger, session and audit stores", () => {
  for (const table of [
    "orion_users", "orion_tenants", "orion_tenant_memberships",
    "orion_owner_browser_policy", "orion_browser_approvals",
    "orion_usage_reservations", "orion_browser_sessions",
    "orion_security_audit_events",
  ]) assert.match(sql, new RegExp("CREATE TABLE IF NOT EXISTS " + table));
});

test("usage reservation idempotency is unique per tenant", () => {
  assert.match(sql, /UNIQUE\s*\(tenant_id,\s*idempotency_key\)/);
});

test("browser session registry supports global active-session cleanup", () => {
  assert.match(sql, /CREATE INDEX IF NOT EXISTS orion_browser_sessions_active_idx[\s\S]*?WHERE state IN \('allocating','active','terminating'\)/);
});

test("tenant tables have row-level security and fail closed without tenant context", () => {
  for (const table of ["orion_tenant_memberships", "orion_browser_approvals", "orion_usage_reservations", "orion_browser_sessions", "orion_security_audit_events"]) {
    assert.match(sql, new RegExp("ALTER TABLE " + table + " ENABLE ROW LEVEL SECURITY"));
  }
  assert.match(sql, /current_setting\('orion\.tenant_id', true\)/);
  assert.match(sql, /current_setting\('orion\.user_id', true\)/);
});

test("audit history rejects update and delete", () => {
  assert.match(sql, /BEFORE UPDATE OR DELETE ON orion_security_audit_events/);
  assert.match(sql, /ORION security audit events are append-only/);
});

test("owner policy starts disabled and kill-switched with bounded limits", () => {
  assert.match(sql, /enabled boolean NOT NULL DEFAULT false/);
  assert.match(sql, /kill_switch boolean NOT NULL DEFAULT true/);
  assert.match(sql, /max_browser_ms BETWEEN 1000 AND 15000/);
  assert.match(sql, /max_concurrent_sessions BETWEEN 1 AND 3/);
});
