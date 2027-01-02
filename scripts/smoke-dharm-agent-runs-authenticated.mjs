import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { createPostgresRemoteBrowserStore } from "../lib/orion-postgres-remote-browser-store.mjs";

const baseUrl = (process.env.DHARM_E2E_BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const adminUrl = process.env.ORION_TEST_DATABASE_URL;
if (!adminUrl) throw new Error("ORION_TEST_DATABASE_URL is required for authenticated DHARM Agent E2E.");
const runtimeUrl = process.env.DHARM_E2E_RUNTIME_DATABASE_URL;
if (!runtimeUrl) throw new Error("DHARM_E2E_RUNTIME_DATABASE_URL is required for runtime RLS verification.");
const admin = new Pool({ connectionString: adminUrl, max: 1 });
const runtime = new Pool({ connectionString: runtimeUrl, max: 1 });
const userId = randomUUID();
const tenantId = "dharm-e2e-" + randomUUID().replaceAll("-", "").slice(0, 20);
const otherUserId = randomUUID();
const otherTenantId = "dharm-e2e-" + randomUUID().replaceAll("-", "").slice(0, 20);
const suffix = randomUUID().replaceAll("-", "");
const token = randomBytes(32).toString("base64url");
const tokenHash = createHash("sha256").update(token).digest("hex");
const otherToken = randomBytes(32).toString("base64url");
const otherTokenHash = createHash("sha256").update(otherToken).digest("hex");
const cookie = "orion_auth_session=" + token;
const otherCookie = "orion_auth_session=" + otherToken;
const documentId = randomUUID();
const requestId = prefix => prefix + "_" + suffix.slice(0, 24);

async function readJson(response, label) {
  const payload = await response.json().catch(() => ({}));
  assert.ok(response.ok, label + " returned HTTP " + response.status + ": " + JSON.stringify(payload));
  return payload;
}

async function getRun(runId) {
  const response = await fetch(baseUrl + "/api/dharm/agent/runs?runId=" + encodeURIComponent(runId), {
    headers: { Cookie: cookie },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  return (await readJson(response, "Authenticated run status")).run;
}

try {
  await admin.query(
    "INSERT INTO orion_users (id,auth_provider,provider_subject) VALUES ($1,'phase1-auth-e2e',$2)",
    [userId, "phase1-" + suffix],
  );
  await admin.query(
    "INSERT INTO orion_tenants (id,display_name) VALUES ($1,'DHARM Phase 1 authenticated E2E')",
    [tenantId],
  );
  await admin.query(
    "INSERT INTO orion_users (id,auth_provider,provider_subject) VALUES ($1,'phase1-auth-e2e',$2)",
    [otherUserId, "phase1-other-" + suffix],
  );
  await admin.query(
    "INSERT INTO orion_tenants (id,display_name) VALUES ($1,'DHARM Phase 1 isolated E2E tenant')",
    [otherTenantId],
  );
  await admin.query(
    "INSERT INTO orion_tenant_memberships (user_id,tenant_id,role,active) VALUES ($1,$2,'owner',true),($3,$4,'owner',true)",
    [userId, tenantId, otherUserId, otherTenantId],
  );
  await admin.query(
    "INSERT INTO orion_auth_sessions (user_id,token_hash,expires_at) VALUES ($1,$2,now()+interval '10 minutes'),($3,$4,now()+interval '10 minutes')",
    [userId, tokenHash, otherUserId, otherTokenHash],
  );

  const runtimeClient = await runtime.connect();
  try {
    await runtimeClient.query("BEGIN");
    await runtimeClient.query("SELECT set_config('orion.auth_token_hash',$1,true)", [tokenHash]);
    const sessionVisible = await runtimeClient.query(
      "SELECT user_id::text AS user_id FROM orion_auth_sessions WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at>now()",
      [tokenHash],
    );
    assert.equal(sessionVisible.rowCount, 1, "Runtime RLS must expose the seeded session only by its token hash.");
    const authAdapterQuery = await runtimeClient.query(
      "SELECT s.user_id::text AS user_id FROM orion_auth_sessions s JOIN orion_users u ON u.id=s.user_id WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>now() AND u.disabled_at IS NULL",
      [tokenHash],
    );
    assert.equal(authAdapterQuery.rowCount, 1, "Runtime RLS must permit the exact authenticated-session lookup used by the application.");
    const adapterSession = await createPostgresRemoteBrowserStore({ pool: runtime }).readAuthSession(tokenHash);
    assert.equal(adapterSession?.userId, userId, "The production session-store adapter must resolve the same session under runtime RLS.");
    await runtimeClient.query("SELECT set_config('orion.user_id',$1,true)", [userId]);
    const membershipVisible = await runtimeClient.query(
      "SELECT tenant_id FROM orion_tenant_memberships WHERE user_id=$1::uuid AND active=true AND revoked_at IS NULL",
      [userId],
    );
    assert.equal(membershipVisible.rowCount, 1, "Runtime RLS must expose the authenticated user's active tenant membership.");
    await runtimeClient.query("COMMIT");
  } catch (error) {
    await runtimeClient.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    runtimeClient.release();
  }

  const knowledgeText = "DHARM Phase 1 authenticated retrieval sentinel: employee handbook leave policy permits 24 days of annual leave.";
  await admin.query(
    `INSERT INTO dharm_knowledge_documents
     (id,tenant_id,uploaded_by,title,source_name,mime_type,content_sha256,status)
     VALUES ($1,$2,$3,'DHARM Phase 1 E2E Evidence','phase1-e2e.txt','text/plain',$4,'ready')`,
    [documentId, tenantId, userId, createHash("sha256").update(knowledgeText).digest("hex")],
  );
  await admin.query(
    "INSERT INTO dharm_knowledge_chunks (document_id,tenant_id,chunk_index,content) VALUES ($1,$2,0,$3)",
    [documentId, tenantId, knowledgeText],
  );

  // Exercise authenticated tenant-scoped RAG retrieval and exact source provenance.
  const retrievalResponse = await fetch(baseUrl + "/api/v1/retrieval/query", {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie },
    body: JSON.stringify({ query: "employee handbook leave policy", limit: 5 }),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const retrieval = await readJson(retrievalResponse, "Authenticated tenant RAG retrieval");
  assert.ok(retrieval.results.some(item =>
    item.documentId === documentId &&
    item.title === "DHARM Phase 1 E2E Evidence" &&
    item.sourceName === "phase1-e2e.txt" &&
    item.content.includes("24 days of annual leave")
  ), "RAG must return exact tenant source metadata and grounded chunk content.");
  const crossTenantResponse = await fetch(baseUrl + "/api/v1/retrieval/query", {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie: otherCookie },
    body: JSON.stringify({ query: "employee handbook leave policy", limit: 5 }),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const crossTenant = await readJson(crossTenantResponse, "Cross-tenant RAG denial");
  assert.equal(crossTenant.results.length, 0, "Another tenant must not retrieve this tenant's source.");

  // Exercise real Agent run creation and lifecycle persistence through the
  // authenticated Next.js route. The direct-search path does not call a model.
  const agentResponse = await fetch(baseUrl + "/api/dharm/agent", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream", cookie },
    body: JSON.stringify({
      message: "search_web official India education ministry Samagra Shiksha scheme",
      messages: [],
      taskMode: "agent",
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(150_000),
  });
  assert.equal(agentResponse.status, 200, "Authenticated Agent request must be accepted.");
  const runId = agentResponse.headers.get("x-dharm-agent-run-id");
  assert.match(runId || "", /^[0-9a-f-]{36}$/i, "Authenticated Agent response must expose its durable run ID.");
  const streamText = await agentResponse.text();
  const streamedTasks = streamText.split("\n").flatMap(line => {
    const data = line.trim().startsWith("data:") ? line.trim().slice(5).trim() : "";
    if (!data || data === "[DONE]") return [];
    try {
      const event = JSON.parse(data);
      return event.dharm_task ? [event.dharm_task] : [];
    } catch { return []; }
  });
  assert.ok(streamedTasks.length >= 2, "Agent must stream lifecycle events.");
  assert.ok(streamedTasks.every(event => event.durable === true), "Every authenticated Agent lifecycle event must be marked durable.");
  const persisted = await getRun(runId);
  assert.equal(persisted.id, runId);
  assert.ok(["completed", "failed", "cancelled"].includes(persisted.status));
  assert.deepEqual(persisted.events.map(event => event.sequence), persisted.events.map((_, index) => index + 1));
  assert.equal(persisted.events[0].state, "created");
  assert.equal(persisted.events.at(-1).state, persisted.status);
  assert.equal(persisted.events.at(-1).eventType, "done");

  // Seed a created run using the disposable database owner, then exercise the
  // authenticated cancellation HTTP endpoint and read back the durable event.
  const cancelRequestId = requestId("cancel_e2e");
  const seeded = await admin.query(
    "INSERT INTO dharm_agent_runs (user_id,tenant_id,request_id,task_mode,status) VALUES ($1,$2,$3,'agent','created') RETURNING id::text AS id",
    [userId, tenantId, cancelRequestId],
  );
  const cancelRunId = seeded.rows[0].id;
  await admin.query(
    "INSERT INTO dharm_agent_run_events (run_id,user_id,tenant_id,sequence,event_type,state,detail) VALUES ($1,$2,$3,1,'status','created','Task created')",
    [cancelRunId, userId, tenantId],
  );
  const cancelResponse = await fetch(baseUrl + "/api/dharm/agent/runs/" + cancelRunId + "/cancel", {
    method: "POST",
    headers: { "Content-Type": "application/json", cookie },
    body: JSON.stringify({ reason: "phase1-e2e" }),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  const cancelPayload = await readJson(cancelResponse, "Authenticated Agent cancellation");
  assert.equal(cancelPayload.run.status, "cancelled");
  const cancelledRun = await getRun(cancelRunId);
  assert.equal(cancelledRun.status, "cancelled");
  assert.deepEqual(cancelledRun.events.map(event => event.state), ["created", "cancelled"]);

  // Exercise the actual retry HTTP adapter and confirm the child remains bound
  // to the same authenticated user and tenant. The bounded direct-search path
  // runs without invoking a model completion.
  const retryResponse = await fetch(baseUrl + "/api/v1/agents/runs/" + cancelRunId + "/retry", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream", Cookie: cookie },
    body: JSON.stringify({
      message: "search_web official India education ministry Samagra Shiksha scheme",
      messages: [],
      taskMode: "agent",
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(150_000),
  });
  assert.equal(retryResponse.status, 200, "Authenticated retry endpoint must accept a cancelled parent.");
  const retryRunId = retryResponse.headers.get("x-dharm-agent-run-id");
  assert.match(retryRunId || "", /^[0-9a-f-]{36}$/i, "Retry response must expose its durable child run ID.");
  await retryResponse.body?.cancel().catch(() => {});
  const retried = await getRun(retryRunId);
  assert.equal(retried.parentRunId, cancelRunId);
  assert.equal(retried.retryCount, 1);
  assert.equal(retried.taskMode, "agent");

  console.log(JSON.stringify({
    status: "passed",
    authenticatedRun: { id: runId, state: persisted.status, events: persisted.events.map(event => event.state) },
    cancellation: { id: cancelRunId, state: cancelledRun.status, events: cancelledRun.events.map(event => event.state) },
    retry: { id: retryRunId, parentRunId: retried.parentRunId, retryCount: retried.retryCount, state: retried.status },
    rag: { documentId, title: "DHARM Phase 1 E2E Evidence", sourceName: "phase1-e2e.txt", crossTenantResults: crossTenant.results.length },
  }, null, 2));
} finally {
  await admin.query("DELETE FROM dharm_agent_runs WHERE user_id IN ($1,$2) AND tenant_id IN ($3,$4)", [userId, otherUserId, tenantId, otherTenantId]).catch(() => {});
  await admin.query("DELETE FROM dharm_knowledge_documents WHERE id=$1", [documentId]).catch(() => {});
  await admin.query("DELETE FROM orion_auth_sessions WHERE user_id IN ($1,$2)", [userId, otherUserId]).catch(() => {});
  await admin.query("DELETE FROM orion_tenant_memberships WHERE user_id IN ($1,$2)", [userId, otherUserId]).catch(() => {});
  await admin.query("DELETE FROM orion_tenants WHERE id IN ($1,$2)", [tenantId, otherTenantId]).catch(() => {});
  await admin.query("DELETE FROM orion_users WHERE id IN ($1,$2)", [userId, otherUserId]).catch(() => {});
  await runtime.end();
  await admin.end();
}
