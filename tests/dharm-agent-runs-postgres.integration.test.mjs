import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { createPostgresAgentRunStore } from "../lib/dharm-agent-run-store.mjs";

const enabled = Boolean(process.env.DATABASE_URL && process.env.ORION_TEST_DATABASE_URL);

test("PostgreSQL RLS isolates durable Agent runs and events by user and tenant", { skip: !enabled }, async () => {
  const admin = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_SSL === "require" ? { rejectUnauthorized: true } : false,
    max: 1,
  });
  const runtime = new Pool({
    connectionString: process.env.ORION_TEST_DATABASE_URL,
    ssl: process.env.ORION_TEST_DATABASE_SSL === "require" ? { rejectUnauthorized: true } : false,
    max: 1,
  });
  const userA = randomUUID();
  const userB = randomUUID();
  const tenantA = "dharm-run-" + randomUUID().replaceAll("-", "").slice(0, 20);
  const tenantB = "dharm-run-" + randomUUID().replaceAll("-", "").slice(0, 20);
  const suffix = randomUUID();
  let runId = null;

  try {
    await admin.query(
      "INSERT INTO orion_users (id,auth_provider,provider_subject) VALUES ($1,'phase1-agent-ci',$2),($3,'phase1-agent-ci',$4)",
      [userA, "phase1-a-" + suffix, userB, "phase1-b-" + suffix],
    );
    await admin.query(
      "INSERT INTO orion_tenants (id,display_name) VALUES ($1,'DHARM Agent A'),($2,'DHARM Agent B')",
      [tenantA, tenantB],
    );
    await admin.query(
      "INSERT INTO orion_tenant_memberships (user_id,tenant_id,role,active) VALUES ($1,$2,'owner',true),($3,$4,'owner',true)",
      [userA, tenantA, userB, tenantB],
    );

    const store = createPostgresAgentRunStore({ pool: runtime });
    const identityA = { userId: userA, tenantId: tenantA };
    const identityB = { userId: userB, tenantId: tenantB };
    const created = await store.createRun(identityA, {
      requestId: "request_" + suffix.replaceAll("-", "").slice(0, 20),
      taskMode: "agent",
    });
    runId = created.id;
    assert.equal(created.status, "created");

    assert.equal((await store.transitionRun(identityA, runId, "planning", "Planning")).ok, true);
    assert.equal((await store.transitionRun(identityA, runId, "running", "Running")).ok, true);
    assert.equal((await store.transitionRun(identityA, runId, "verifying", "Verifying")).ok, true);
    const completed = await store.transitionRun(identityA, runId, "completed", "Verified");
    assert.equal(completed.ok, true);
    assert.equal(completed.event.eventType, "done");

    const own = await store.getRun(identityA, runId);
    assert.equal(own.status, "completed");
    assert.deepEqual(own.events.map(event => event.state), [
      "created", "planning", "running", "verifying", "completed",
    ]);

    assert.equal(await store.getRun(identityB, runId), null);
    assert.equal(await store.getRun({ userId: userA, tenantId: tenantB }, runId), null);

    const noContext = await runtime.query("SELECT count(*)::int AS count FROM dharm_agent_runs");
    assert.equal(noContext.rows[0].count, 0);
  } finally {
    if (runId) await admin.query("DELETE FROM dharm_agent_runs WHERE id=$1", [runId]).catch(() => {});
    await admin.query("DELETE FROM orion_tenant_memberships WHERE user_id IN ($1,$2)", [userA, userB]).catch(() => {});
    await admin.query("DELETE FROM orion_tenants WHERE id IN ($1,$2)", [tenantA, tenantB]).catch(() => {});
    await admin.query("DELETE FROM orion_users WHERE id IN ($1,$2)", [userA, userB]).catch(() => {});
    await runtime.end();
    await admin.end();
  }
});
