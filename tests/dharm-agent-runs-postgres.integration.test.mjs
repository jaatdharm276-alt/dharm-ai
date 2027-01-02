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
    assert.equal((await store.createRetryRun(identityA, {
      parentRunId: runId,
      requestId: "retry_completed_" + suffix.replaceAll("-", "").slice(0, 16),
    })).reason, "parent_run_not_retryable");

    const cancelledParent = await store.createRun(identityA, {
      requestId: "cancelled_parent_" + suffix.replaceAll("-", "").slice(0, 14),
      taskMode: "agent",
    });
    assert.equal((await store.transitionRun(identityA, cancelledParent.id, "planning", "Planning cancellation test")).ok, true);
    const cancelled = await store.transitionRun(identityA, cancelledParent.id, "cancelled", "User pressed Stop");
    assert.equal(cancelled.ok, true);
    assert.equal(cancelled.event.eventType, "done");
    const cancelledStatus = await store.getRun(identityA, cancelledParent.id);
    assert.equal(cancelledStatus.status, "cancelled");
    assert.deepEqual(cancelledStatus.events.map(event => event.state), ["created", "planning", "cancelled"]);
    const retryAfterCancel = await store.createRetryRun(identityA, {
      parentRunId: cancelledParent.id,
      requestId: "retry_cancelled_" + suffix.replaceAll("-", "").slice(0, 12),
      taskMode: "agent",
    });
    assert.equal(retryAfterCancel.ok, true);
    assert.equal(retryAfterCancel.run.parentRunId, cancelledParent.id);
    assert.equal(retryAfterCancel.run.retryCount, 1);

    const failedParent = await store.createRun(identityA, {
      requestId: "failed_parent_" + suffix.replaceAll("-", "").slice(0, 16),
      taskMode: "agent",
    });
    assert.equal((await store.transitionRun(identityA, failedParent.id, "failed", "Initial run failed", "AGENT_RUN_FAILED")).ok, true);
    const crossTenantRetry = await store.createRetryRun(identityB, {
      parentRunId: failedParent.id,
      requestId: "cross_tenant_retry_" + suffix.replaceAll("-", "").slice(0, 12),
      taskMode: "agent",
    });
    assert.equal(crossTenantRetry.reason, "parent_run_not_found");

    let retryParent = failedParent;
    let finalRetry = null;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const retry = await store.createRetryRun(identityA, {
        parentRunId: retryParent.id,
        requestId: "retry_" + attempt + "_" + suffix.replaceAll("-", "").slice(0, 16),
        taskMode: "agent",
      });
      assert.equal(retry.ok, true);
      assert.equal(retry.run.retryCount, attempt);
      assert.equal(retry.run.parentRunId, retryParent.id);
      finalRetry = retry.run;
      if (attempt === 1) {
        const duplicateRetry = await store.createRetryRun(identityA, {
          parentRunId: failedParent.id,
          requestId: "retry_duplicate_" + suffix.replaceAll("-", "").slice(0, 16),
          taskMode: "agent",
        });
        assert.equal(duplicateRetry.reason, "retry_already_created");
      }
      if (attempt < 3) {
        assert.equal((await store.transitionRun(identityA, retry.run.id, "failed", "Retry failed", "AGENT_RUN_FAILED")).ok, true);
      }
      retryParent = retry.run;
    }
    assert.equal((await store.transitionRun(identityA, finalRetry.id, "failed", "Retry failed", "AGENT_RUN_FAILED")).ok, true);
    const retryLimit = await store.createRetryRun(identityA, {
      parentRunId: finalRetry.id,
      requestId: "retry_4_" + suffix.replaceAll("-", "").slice(0, 16),
      taskMode: "agent",
    });
    assert.equal(retryLimit.reason, "retry_limit_reached");
    const retryStatus = await store.getRun(identityA, finalRetry.id);
    assert.equal(retryStatus.retryCount, 3);
    assert.equal(retryStatus.parentRunId !== null, true);
    assert.equal(await store.getRun(identityB, finalRetry.id), null);

    const runtimeClient = await runtime.connect();
    try {
      await runtimeClient.query("BEGIN");
      await runtimeClient.query(
        "SELECT set_config('orion.user_id',$1,true),set_config('orion.tenant_id',$2,true)",
        [userA, tenantA],
      );
      await runtimeClient.query("SAVEPOINT immutable_agent_run");
      await assert.rejects(
        () => runtimeClient.query("UPDATE dharm_agent_runs SET retry_count=2 WHERE id=$1", [finalRetry.id]),
        /identity and retry lineage are immutable/i,
      );
      await runtimeClient.query("ROLLBACK TO SAVEPOINT immutable_agent_run");
      await runtimeClient.query("SAVEPOINT invalid_agent_transition");
      await assert.rejects(
        () => runtimeClient.query(
          "UPDATE dharm_agent_runs SET status='completed',completed_at=now() WHERE id=$1",
          [finalRetry.id],
        ),
        /Invalid Agent run state transition/i,
      );
      await runtimeClient.query("ROLLBACK TO SAVEPOINT invalid_agent_transition");
      await runtimeClient.query("COMMIT");
    } catch (error) {
      await runtimeClient.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      runtimeClient.release();
    }

    const noContext = await runtime.query("SELECT count(*)::int AS count FROM dharm_agent_runs");
    assert.equal(noContext.rows[0].count, 0);
  } finally {
    await admin.query("DELETE FROM dharm_agent_runs WHERE user_id=$1 AND tenant_id=$2", [userA, tenantA]).catch(() => {});
    await admin.query("DELETE FROM orion_tenant_memberships WHERE user_id IN ($1,$2)", [userA, userB]).catch(() => {});
    await admin.query("DELETE FROM orion_tenants WHERE id IN ($1,$2)", [tenantA, tenantB]).catch(() => {});
    await admin.query("DELETE FROM orion_users WHERE id IN ($1,$2)", [userA, userB]).catch(() => {});
    await runtime.end();
    await admin.end();
  }
});
