import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const sql = await readFile(new URL("../db/migrations/007_dharm_agent_runs.sql", import.meta.url), "utf8");

test("durable Agent runs are bound to active tenant membership", () => {
  assert.match(sql, /CREATE TABLE IF NOT EXISTS dharm_agent_runs/);
  assert.match(sql, /FOREIGN KEY \(user_id, tenant_id\)\s+REFERENCES orion_tenant_memberships/);
  assert.match(sql, /UNIQUE \(user_id, tenant_id, request_id\)/);
  assert.match(sql, /status IN \('created','planning','running','verifying','completed','cancelled','failed'\)/);
});

test("Agent run events are ordered, tenant-scoped and terminal-event constrained", () => {
  assert.match(sql, /CREATE TABLE IF NOT EXISTS dharm_agent_run_events/);
  assert.match(sql, /UNIQUE \(run_id, sequence\)/);
  assert.match(sql, /CHECK \(\(state IN \('completed','cancelled','failed'\)\) = \(event_type = 'done'\)\)/);
  assert.match(sql, /ALTER TABLE dharm_agent_run_events FORCE ROW LEVEL SECURITY/);
  assert.match(sql, /dharm_agent_run_events_tenant_scope/);
});

test("schema deliberately excludes prompt and response body persistence", () => {
  assert.doesNotMatch(sql, /\b(prompt|transcript|tool_arguments|response_body|result_body)\b/i);
});
