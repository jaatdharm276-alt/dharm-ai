import test from "node:test";
import assert from "node:assert/strict";
import { GET } from "../app/api/dharm/agent/runs/route.js";

test("Agent run status API denies unauthenticated callers before reading run IDs", async () => {
  const response = await GET(new Request("https://example.test/api/dharm/agent/runs?runId=00000000-0000-4000-8000-000000000099"));
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const body = await response.json();
  assert.match(body.error, /Authenticated active tenant membership/);
});
