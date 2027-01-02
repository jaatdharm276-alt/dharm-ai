import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const route = await readFile(
  new URL("../app/api/dharm/agent/runs/route.js", import.meta.url),
  "utf8",
);

test("Agent run status route resolves authenticated tenant context before database access", () => {
  const authIndex = route.indexOf("resolveDharmRequestContext(request,");
  const storeIndex = route.indexOf("const store = createPostgresAgentRunStore(");
  assert.ok(authIndex >= 0);
  assert.ok(storeIndex > authIndex);
  assert.ok(route.includes("if (!requestContext.ok)"));
  assert.ok(route.includes("status: 401"));
});

test("Agent run status route validates the run ID and disables caching", () => {
  assert.ok(route.includes('searchParams.get("runId")'));
  assert.ok(route.includes("status: 400"));
  assert.ok(route.includes('"Cache-Control": "no-store"'));
});

test("Agent run status response does not disclose user or tenant identifiers", () => {
  const responseStart = route.indexOf("run: {");
  assert.ok(responseStart >= 0);
  const responseBody = route.slice(responseStart, route.indexOf("}, { headers:", responseStart));
  assert.doesNotMatch(responseBody, /userId|tenantId/);
  assert.ok(responseBody.includes("events: run.events"));
});


test("Agent cancellation endpoint authenticates tenant context before durable state mutation", async () => {
  const cancel = await readFile(
    new URL("../app/api/dharm/agent/runs/[runId]/cancel/route.js", import.meta.url),
    "utf8",
  );
  const authIndex = cancel.indexOf("resolveDharmRequestContext(request, \"agent\")");
  const storeIndex = cancel.indexOf("createPostgresAgentRunStore(");
  const transitionIndex = cancel.indexOf('transitionRun(');
  assert.ok(authIndex >= 0);
  assert.ok(storeIndex > authIndex);
  assert.ok(transitionIndex > storeIndex);
  assert.match(cancel, /status === 401/);
  assert.match(cancel, /"cancelled"/);
  assert.match(cancel, /"Cache-Control": "no-store"/);
});

test("DHARM Stop action persists cancellation before aborting the stream", async () => {
  const page = await readFile(new URL("../app/dharm/dharm-chat.jsx", import.meta.url), "utf8");
  const stopStart = page.indexOf("async function stopCurrentTask()");
  const stopEnd = page.indexOf("function toggleVoiceOutput()", stopStart);
  assert.ok(stopStart >= 0 && stopEnd > stopStart);
  const stopHandler = page.slice(stopStart, stopEnd);
  assert.match(stopHandler, /\/api\/dharm\/agent\/runs\/.*\/cancel/);
  assert.ok(stopHandler.indexOf("await fetch(") < stopHandler.indexOf("abortRef.current?.abort()"));
  assert.match(page, /onClick=\{stopCurrentTask\}/);
});


test("Agent lifecycle persistence is queued before SSE emission so disconnects cannot suppress database events", async () => {
  const agent = await readFile(new URL("../app/api/agent/route.js", import.meta.url), "utf8");
  const mainStart = agent.indexOf("const taskLifecycle = isDharm ?");
  const mainEnd = agent.indexOf("const emitStatus =", mainStart);
  assert.ok(mainStart >= 0 && mainEnd > mainStart);
  const lifecycle = agent.slice(mainStart, mainEnd);
  assert.ok(lifecycle.indexOf("persistenceQueue = persistenceQueue.then") < lifecycle.indexOf("try { emit({ dharm_task:"));
  assert.match(lifecycle, /Client disconnected; persistence continues/);
  const directStart = agent.indexOf("const directLifecycle = isDharm ?");
  const directEnd = agent.indexOf("const emitStatus =", directStart);
  assert.ok(directStart >= 0 && directEnd > directStart);
  const directLifecycle = agent.slice(directStart, directEnd);
  assert.ok(directLifecycle.indexOf("persistenceQueue = persistenceQueue.then") < directLifecycle.indexOf("try { emit({ dharm_task:"));
});
