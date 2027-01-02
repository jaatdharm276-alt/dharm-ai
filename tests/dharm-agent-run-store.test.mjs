import test from "node:test";
import assert from "node:assert/strict";
import { createPostgresAgentRunStore } from "../lib/dharm-agent-run-store.mjs";

const identity = {
  ok: true,
  userId: "00000000-0000-4000-8000-000000000001",
  tenantId: "tenant_123",
};
const runId = "00000000-0000-4000-8000-000000000099";

function mockPool(handler) {
  const calls = [];
  const client = {
    query: async (sql, values = []) => {
      calls.push({ sql: String(sql), values });
      return handler(String(sql), values, calls.length);
    },
    release: () => calls.push({ sql: "RELEASE", values: [] }),
  };
  return { pool: { connect: async () => client }, calls };
}

test("store requires a trusted pool and validates identity before connecting", async () => {
  assert.throws(() => createPostgresAgentRunStore(), /trusted PostgreSQL pool/);
  let connected = false;
  const store = createPostgresAgentRunStore({
    pool: { connect: async () => { connected = true; throw new Error("unexpected"); } },
  });
  await assert.rejects(
    store.createRun({ userId: "not-a-uuid", tenantId: "tenant_123" }, {
      requestId: "request_1234567890",
    }),
    /verified DHARM user and tenant identity/,
  );
  assert.equal(connected, false);
});

test("createRun is idempotent and records the initial lifecycle event", async () => {
  const run = {
    id: runId,
    userId: identity.userId,
    tenantId: identity.tenantId,
    requestId: "request_1234567890",
    taskMode: "agent",
    status: "created",
  };
  const { pool, calls } = mockPool(async sql => {
    if (sql.includes("INSERT INTO dharm_agent_runs")) return { rows: [run], rowCount: 1 };
    if (sql.includes("INSERT INTO dharm_agent_run_events")) return { rows: [], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  });
  const store = createPostgresAgentRunStore({ pool });
  const result = await store.createRun(identity, { requestId: run.requestId });
  assert.equal(result.id, runId);
  assert.equal(result.sequence, 1);
  assert.equal(calls[1].values[0], identity.userId);
  assert.equal(calls[2].values[0], identity.tenantId);
  assert.equal(calls.some(call => call.sql.includes("INSERT INTO dharm_agent_run_events")), true);
  assert.equal(calls.at(-2).sql, "COMMIT");
  assert.equal(calls.at(-1).sql, "RELEASE");
});

test("transitionRun enforces allowed state transitions and appends one event", async () => {
  const run = { id: runId, status: "planning" };
  const event = { sequence: 2, eventType: "status", state: "running", detail: "Started" };
  const { pool, calls } = mockPool(async sql => {
    if (sql.includes("SELECT id::text AS id,status FROM dharm_agent_runs")) return { rows: [run], rowCount: 1 };
    if (sql.includes("UPDATE dharm_agent_runs")) return { rows: [{ ...run, status: "running" }], rowCount: 1 };
    if (sql.includes("MAX(sequence)")) return { rows: [{ sequence: 2 }], rowCount: 1 };
    if (sql.includes("INSERT INTO dharm_agent_run_events")) return { rows: [event], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  });
  const store = createPostgresAgentRunStore({ pool });
  const result = await store.transitionRun(identity, runId, "running", "Started");
  assert.equal(result.ok, true);
  assert.equal(result.run.status, "running");
  assert.equal(result.event.sequence, 2);
  assert.equal(calls.some(call => call.sql.includes("FOR UPDATE")), true);
});

test("transitionRun refuses skipped states and terminal replay", async () => {
  const { pool } = mockPool(async sql => {
    if (sql.includes("SELECT id::text AS id,status FROM dharm_agent_runs")) return { rows: [{ id: runId, status: "planning" }], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  });
  const store = createPostgresAgentRunStore({ pool });
  assert.equal((await store.transitionRun(identity, runId, "completed")).reason, "invalid_transition");
  const terminalPool = mockPool(async sql => {
    if (sql.includes("SELECT id::text AS id,status FROM dharm_agent_runs")) return { rows: [{ id: runId, status: "completed" }], rowCount: 1 };
    return { rows: [], rowCount: 0 };
  });
  const terminalStore = createPostgresAgentRunStore({ pool: terminalPool.pool });
  assert.equal((await terminalStore.transitionRun(identity, runId, "cancelled")).reason, "task_already_terminal");
});

test("getRun returns only the requested user's run and ordered events", async () => {
  const { pool } = mockPool(async sql => {
    if (sql.includes("FROM dharm_agent_runs WHERE id=")) return { rows: [{ id: runId, status: "running" }], rowCount: 1 };
    if (sql.includes("FROM dharm_agent_run_events")) return { rows: [{ sequence: 1, state: "created" }, { sequence: 2, state: "planning" }], rowCount: 2 };
    return { rows: [], rowCount: 0 };
  });
  const store = createPostgresAgentRunStore({ pool });
  const result = await store.getRun(identity, runId);
  assert.equal(result.status, "running");
  assert.deepEqual(result.events.map(event => event.sequence), [1, 2]);
  assert.equal(await store.getRun(identity, "bad"), null);
});
