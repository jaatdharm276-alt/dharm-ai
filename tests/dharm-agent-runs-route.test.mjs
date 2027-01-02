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
