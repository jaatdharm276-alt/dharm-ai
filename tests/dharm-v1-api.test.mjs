import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const chat = await readFile(new URL("../app/api/v1/chat/completions/route.js", import.meta.url), "utf8");
const agents = await readFile(new URL("../app/api/v1/agents/runs/route.js", import.meta.url), "utf8");
const agentRunStatus = await readFile(new URL("../app/api/v1/agents/runs/[runId]/route.js", import.meta.url), "utf8");
const agentRetry = await readFile(new URL("../app/api/v1/agents/runs/[runId]/retry/route.js", import.meta.url), "utf8");
const capabilities = await readFile(new URL("../app/api/v1/capabilities/route.js", import.meta.url), "utf8");
const files = await readFile(new URL("../app/api/v1/files/route.js", import.meta.url), "utf8");
const retrieval = await readFile(new URL("../app/api/v1/retrieval/query/route.js", import.meta.url), "utf8");
const models = await readFile(new URL("../app/api/v1/models/route.js", import.meta.url), "utf8");
const chatHandler = await readFile(new URL("../app/api/chat/route.js", import.meta.url), "utf8");
const agentHandler = await readFile(new URL("../app/api/agent/route.js", import.meta.url), "utf8");
const dharmChat = await readFile(new URL("../app/dharm/dharm-chat.jsx", import.meta.url), "utf8");

test("versioned Chat API delegates to the existing DHARM Chat handler", () => {
  assert.ok(chat.includes('export { POST } from "../../../dharm/chat/route.js"'));
  assert.ok(chatHandler.includes('requestPath.startsWith("/api/v1/")'));
});

test("versioned Agent API exposes run creation and authorized status", () => {
  assert.ok(agents.includes('export { POST } from "../../../dharm/agent/route.js"'));
  assert.ok(agents.includes('export { GET } from "../../../dharm/agent/runs/route.js"'));
  assert.ok(agentRunStatus.includes("getRunStatus"));
  assert.ok(agentRunStatus.includes("params?.runId"));
  assert.ok(agentRetry.includes("createAgentRun"));
  assert.ok(agentRetry.includes("retryOfRunId: runId"));
  assert.ok(agentRetry.includes("MAX_RETRY_BODY_BYTES"));
  assert.ok(agentHandler.includes("isDharmRetryRequest && !requestContext?.ok"));
  assert.ok(agentHandler.includes('requestPath.startsWith("/api/v1/")'));
});

test("versioned capabilities API delegates to server-derived capability status", () => {
  assert.ok(capabilities.includes('export { GET } from "../../dharm/capabilities/route.js"'));
});

test("versioned file API delegates to authenticated DHARM knowledge ingestion", () => {
  assert.ok(files.includes('export { POST, GET, DELETE } from "../../dharm/knowledge/documents/route.js"'));
});

test("versioned retrieval API bounds and validates requests before tenant-scoped search", () => {
  assert.ok(retrieval.includes("MAX_REQUEST_BYTES"));
  assert.ok(retrieval.includes("query.length > 4000"));
  assert.ok(retrieval.includes("limit > 10"));
  assert.ok(retrieval.includes("return searchKnowledge(delegatedRequest)"));
});

test("versioned model catalogue exposes only DHARM product aliases and capabilities", () => {
  assert.ok(models.includes('id: "dharm-chat"'));
  assert.ok(models.includes('id: "dharm-agent"'));
  assert.ok(models.includes('Cache-Control": "no-store"'));
  assert.doesNotMatch(models, /provider|api[_-]?key|secret/i);
});


test("interrupted Agent streams retain a durable retry handle and abort the active request", () => {
  assert.ok(dharmChat.includes("new AbortController()"));
  assert.ok(dharmChat.includes("signal: controller.signal"));
  assert.ok(dharmChat.includes("encodeURIComponent(retryOfRunId)"));
  assert.ok(dharmChat.includes("/retry"));
  assert.ok(dharmChat.includes("activeRunIdRef.current && activeRunDurableRef.current"));
  assert.ok(dharmChat.includes('response.headers.get("x-dharm-agent-run-id")'));
  assert.ok(agentHandler.includes('"X-Dharm-Agent-Run-Id": durableRun.id'));
  assert.ok(dharmChat.includes("abortRef.current?.abort()"));
});
