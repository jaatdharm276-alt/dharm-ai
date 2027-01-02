const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TENANT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{2,127}$/;
const REQUEST_ID = /^[A-Za-z0-9_-]{16,80}$/;
const STATES = new Set(["created","planning","running","verifying","completed","cancelled","failed"]);
const TERMINAL = new Set(["completed","cancelled","failed"]);
const TRANSITIONS = Object.freeze({
  created: new Set(["planning","cancelled","failed"]),
  planning: new Set(["running","cancelled","failed"]),
  running: new Set(["verifying","cancelled","failed"]),
  verifying: new Set(["completed","cancelled","failed"]),
  completed: new Set(),
  cancelled: new Set(),
  failed: new Set(),
});
const TASK_MODES = new Set(["chat","study","work","content","agent"]);

function assertIdentity(identity) {
  if (!identity || typeof identity.userId !== "string" || !UUID.test(identity.userId) ||
      typeof identity.tenantId !== "string" || !TENANT_ID.test(identity.tenantId)) {
    throw new TypeError("A verified DHARM user and tenant identity is required.");
  }
}

function sanitizeDetail(value) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 240);
}

export function createPostgresAgentRunStore({ pool } = {}) {
  if (!pool || typeof pool.connect !== "function") {
    throw new TypeError("A trusted PostgreSQL pool is required.");
  }

  async function transaction(identity, work) {
    assertIdentity(identity);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('orion.user_id', $1, true)", [identity.userId]);
      await client.query("SELECT set_config('orion.tenant_id', $1, true)", [identity.tenantId]);
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch {}
      throw error;
    } finally {
      client.release();
    }
  }

  async function createRun(identity, { requestId, taskMode = "agent" } = {}) {
    if (typeof requestId !== "string" || !REQUEST_ID.test(requestId)) {
      throw new TypeError("A valid requestId is required.");
    }
    if (typeof taskMode !== "string" || !TASK_MODES.has(taskMode)) {
      throw new TypeError("Unsupported task mode.");
    }
    return transaction(identity, async client => {
      const inserted = await client.query(
        `INSERT INTO dharm_agent_runs (user_id,tenant_id,request_id,task_mode,status)
         VALUES ($1::uuid,$2,$3,$4,'created')
         ON CONFLICT (user_id,tenant_id,request_id) DO NOTHING
         RETURNING id::text AS id,user_id::text AS "userId",tenant_id AS "tenantId",
           request_id AS "requestId",task_mode AS "taskMode",status,
           parent_run_id::text AS "parentRunId",retry_count AS "retryCount",
           failure_code AS "failureCode",created_at AS "createdAt",
           updated_at AS "updatedAt",completed_at AS "completedAt"`,
        [identity.userId, identity.tenantId, requestId, taskMode],
      );
      if (!inserted.rows[0]) {
        const existing = await client.query(
          `SELECT id::text AS id,user_id::text AS "userId",tenant_id AS "tenantId",
            request_id AS "requestId",task_mode AS "taskMode",status,
            parent_run_id::text AS "parentRunId",retry_count AS "retryCount",
            failure_code AS "failureCode",created_at AS "createdAt",
            updated_at AS "updatedAt",completed_at AS "completedAt"
           FROM dharm_agent_runs
           WHERE user_id=$1::uuid AND tenant_id=$2 AND request_id=$3`,
          [identity.userId, identity.tenantId, requestId],
        );
        return existing.rows[0] || null;
      }
      const run = inserted.rows[0];
      await client.query(
        `INSERT INTO dharm_agent_run_events
         (run_id,user_id,tenant_id,sequence,event_type,state,detail)
         VALUES ($1::uuid,$2::uuid,$3,1,'status','created','Task created')`,
        [run.id, identity.userId, identity.tenantId],
      );
      return { ...run, sequence: 1 };
    });
  }

  async function createRetryRun(identity, { parentRunId, requestId, taskMode = "agent" } = {}) {
    if (typeof parentRunId !== "string" || !UUID.test(parentRunId)) {
      return { ok: false, reason: "invalid_parent_run_id" };
    }
    if (typeof requestId !== "string" || !REQUEST_ID.test(requestId)) {
      return { ok: false, reason: "invalid_request_id" };
    }
    if (typeof taskMode !== "string" || !TASK_MODES.has(taskMode)) {
      return { ok: false, reason: "unsupported_task_mode" };
    }
    return transaction(identity, async client => {
      const parentResult = await client.query(
        `SELECT id::text AS id,status,retry_count AS "retryCount"
         FROM dharm_agent_runs
         WHERE id=$1::uuid AND user_id=$2::uuid AND tenant_id=$3
         FOR UPDATE`,
        [parentRunId, identity.userId, identity.tenantId],
      );
      const parent = parentResult.rows[0];
      if (!parent) return { ok: false, reason: "parent_run_not_found" };
      if (!["failed", "cancelled"].includes(parent.status)) {
        return { ok: false, reason: "parent_run_not_retryable" };
      }
      const retryCount = Number(parent.retryCount || 0) + 1;
      if (retryCount > 3) return { ok: false, reason: "retry_limit_reached" };

      const priorRequest = await client.query(
        `SELECT id::text AS id,user_id::text AS "userId",tenant_id AS "tenantId",
          request_id AS "requestId",task_mode AS "taskMode",status,
          parent_run_id::text AS "parentRunId",retry_count AS "retryCount",
          failure_code AS "failureCode",created_at AS "createdAt",
          updated_at AS "updatedAt",completed_at AS "completedAt"
         FROM dharm_agent_runs
         WHERE user_id=$1::uuid AND tenant_id=$2 AND request_id=$3`,
        [identity.userId, identity.tenantId, requestId],
      );
      if (priorRequest.rows[0]) return { ok: true, run: priorRequest.rows[0], reused: true };

      const existingChild = await client.query(
        `SELECT id::text AS id FROM dharm_agent_runs
         WHERE parent_run_id=$1::uuid AND user_id=$2::uuid AND tenant_id=$3
         LIMIT 1`,
        [parentRunId, identity.userId, identity.tenantId],
      );
      if (existingChild.rows[0]) return { ok: false, reason: "retry_already_created" };

      const inserted = await client.query(
        `INSERT INTO dharm_agent_runs
         (user_id,tenant_id,request_id,task_mode,status,parent_run_id,retry_count)
         VALUES ($1::uuid,$2,$3,$4,'created',$5::uuid,$6)
         ON CONFLICT (user_id,tenant_id,request_id) DO NOTHING
         RETURNING id::text AS id,user_id::text AS "userId",tenant_id AS "tenantId",
           request_id AS "requestId",task_mode AS "taskMode",status,
           parent_run_id::text AS "parentRunId",retry_count AS "retryCount",
           failure_code AS "failureCode",created_at AS "createdAt",
           updated_at AS "updatedAt",completed_at AS "completedAt"`,
        [identity.userId, identity.tenantId, requestId, taskMode, parentRunId, retryCount],
      );
      if (!inserted.rows[0]) {
        const existing = await client.query(
          `SELECT id::text AS id,user_id::text AS "userId",tenant_id AS "tenantId",
            request_id AS "requestId",task_mode AS "taskMode",status,
            parent_run_id::text AS "parentRunId",retry_count AS "retryCount",
            failure_code AS "failureCode",created_at AS "createdAt",
            updated_at AS "updatedAt",completed_at AS "completedAt"
           FROM dharm_agent_runs
           WHERE user_id=$1::uuid AND tenant_id=$2 AND request_id=$3`,
          [identity.userId, identity.tenantId, requestId],
        );
        return existing.rows[0] ? { ok: true, run: existing.rows[0], reused: true } : { ok: false, reason: "retry_creation_conflict" };
      }
      const run = inserted.rows[0];
      await client.query(
        `INSERT INTO dharm_agent_run_events
         (run_id,user_id,tenant_id,sequence,event_type,state,detail)
         VALUES ($1::uuid,$2::uuid,$3,1,'status','created',$4)`,
        [run.id, identity.userId, identity.tenantId, "Retry " + retryCount + " created; client resubmitted task input"],
      );
      return { ok: true, run: { ...run, sequence: 1 }, reused: false };
    });
  }

  async function transitionRun(identity, runId, nextState, detail = "", failureCode = null) {
    if (typeof runId !== "string" || !UUID.test(runId)) {
      return { ok: false, reason: "invalid_run_id" };
    }
    if (typeof nextState !== "string" || !STATES.has(nextState)) {
      return { ok: false, reason: "invalid_state" };
    }
    if (failureCode !== null && (typeof failureCode !== "string" || !/^[A-Z0-9_-]{1,80}$/.test(failureCode))) {
      return { ok: false, reason: "invalid_failure_code" };
    }
    return transaction(identity, async client => {
      const selected = await client.query(
        `SELECT id::text AS id,status FROM dharm_agent_runs
         WHERE id=$1::uuid AND user_id=$2::uuid AND tenant_id=$3 FOR UPDATE`,
        [runId, identity.userId, identity.tenantId],
      );
      const current = selected.rows[0]?.status;
      if (!current) return { ok: false, reason: "run_not_found" };
      if (!TRANSITIONS[current]?.has(nextState)) {
        return { ok: false, reason: TERMINAL.has(current) ? "task_already_terminal" : "invalid_transition" };
      }
      const updated = await client.query(
        `UPDATE dharm_agent_runs
         SET status=$4,updated_at=now(),
             completed_at=CASE WHEN $4 IN ('completed','cancelled','failed') THEN now() ELSE NULL END,
             failure_code=$5
         WHERE id=$1::uuid AND user_id=$2::uuid AND tenant_id=$3 AND status=$6
         RETURNING id::text AS id,user_id::text AS "userId",tenant_id AS "tenantId",
           request_id AS "requestId",task_mode AS "taskMode",status,
           parent_run_id::text AS "parentRunId",retry_count AS "retryCount",
           failure_code AS "failureCode",created_at AS "createdAt",
           updated_at AS "updatedAt",completed_at AS "completedAt"`,
        [runId, identity.userId, identity.tenantId, nextState, failureCode, current],
      );
      if (!updated.rows[0]) return { ok: false, reason: "concurrent_state_change" };
      const seq = await client.query(
        "SELECT COALESCE(MAX(sequence),0)::int + 1 AS sequence FROM dharm_agent_run_events WHERE run_id=$1::uuid",
        [runId],
      );
      const sequence = seq.rows[0]?.sequence;
      const eventType = TERMINAL.has(nextState) ? "done" : "status";
      const event = await client.query(
        `INSERT INTO dharm_agent_run_events
         (run_id,user_id,tenant_id,sequence,event_type,state,detail)
         VALUES ($1::uuid,$2::uuid,$3,$4,$5,$6,$7)
         RETURNING sequence,event_type AS "eventType",state,detail,created_at AS "createdAt"`,
        [runId, identity.userId, identity.tenantId, sequence, eventType, nextState, sanitizeDetail(detail)],
      );
      return { ok: true, run: updated.rows[0], event: event.rows[0] };
    });
  }

  async function getRun(identity, runId) {
    if (typeof runId !== "string" || !UUID.test(runId)) return null;
    return transaction(identity, async client => {
      const result = await client.query(
        `SELECT id::text AS id,user_id::text AS "userId",tenant_id AS "tenantId",
          request_id AS "requestId",task_mode AS "taskMode",status,
          parent_run_id::text AS "parentRunId",retry_count AS "retryCount",
          failure_code AS "failureCode",created_at AS "createdAt",
          updated_at AS "updatedAt",completed_at AS "completedAt"
         FROM dharm_agent_runs WHERE id=$1::uuid AND user_id=$2::uuid AND tenant_id=$3`,
        [runId, identity.userId, identity.tenantId],
      );
      if (!result.rows[0]) return null;
      const events = await client.query(
        `SELECT sequence,event_type AS "eventType",state,detail,created_at AS "createdAt"
         FROM dharm_agent_run_events WHERE run_id=$1::uuid
         ORDER BY sequence ASC LIMIT 500`,
        [runId],
      );
      return { ...result.rows[0], events: events.rows };
    });
  }

  return Object.freeze({ createRun, createRetryRun, transitionRun, getRun });
}
