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

test("Agent retry lineage is tenant-bound and capped at three attempts", () => {
  assert.match(sql, /parent_run_id uuid/);
  assert.match(sql, /retry_count smallint NOT NULL DEFAULT 0 CHECK \(retry_count BETWEEN 0 AND 3\)/);
  assert.match(sql, /FOREIGN KEY \(parent_run_id, user_id, tenant_id\)/);
  assert.match(sql, /ON DELETE CASCADE/);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS dharm_agent_runs_one_retry_per_parent_idx/);
  assert.match(sql, /CREATE TRIGGER dharm_agent_runs_immutable_fields/);
  assert.match(sql, /LANGUAGE plpgsql\s+AS \$function\$[\s\S]*?\$function\$;/);
  assert.match(sql, /NEW\.parent_run_id IS DISTINCT FROM OLD\.parent_run_id/);
  assert.match(sql, /NEW\.retry_count IS DISTINCT FROM OLD\.retry_count/);
  assert.ok(sql.includes("Invalid Agent run state transition"));
  assert.ok(sql.includes("Agent run terminal metadata is immutable"));
  assert.match(sql, /parent_run_id IS NULL AND retry_count = 0/);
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
