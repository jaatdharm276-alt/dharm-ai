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
  assert.match(route, /if\\s*\\(!requestContext\\.ok\\)/);
  assert.match(route, /status:\\s*401/);
});

test("Agent run status route validates the run ID and disables caching", () => {
  assert.match(route, /searchParams\\.get\\("runId"\\)/);
  assert.match(route, /status:\\s*400/);
  assert.match(route, /"Cache-Control":\\s*"no-store"/);
});

test("Agent run status response does not disclose user or tenant identifiers", () => {
  const responseStart = route.indexOf("run: {");
  assert.ok(responseStart >= 0);
  const responseBody = route.slice(responseStart, route.indexOf("}, { headers:", responseStart));
  assert.doesNotMatch(responseBody, /userId|tenantId/);
  assert.match(responseBody, /events:\\s*run\\.events/);
});
