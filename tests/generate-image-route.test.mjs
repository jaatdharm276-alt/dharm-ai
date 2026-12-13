import test from "node:test";
import assert from "node:assert/strict";
import { POST } from "../app/api/generate-image/route.js";

test("image generation endpoint is disabled and cannot spend provider quota", async () => {
  const response = await POST();
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("retry-after"), "86400");
  const body = await response.json();
  assert.equal(body.code, "IMAGE_GENERATION_DISABLED");
  assert.match(body.error, /temporarily disabled/i);
});
