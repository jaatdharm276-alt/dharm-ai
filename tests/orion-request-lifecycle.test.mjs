import test from "node:test";
import assert from "node:assert/strict";
import { finalizeIfCurrentRequest } from "../lib/orion-request-lifecycle.mjs";

test("finalizes the request that still owns the active controller", () => {
  const controller = new AbortController();
  let finalized = 0;
  const result = finalizeIfCurrentRequest(controller, controller, () => { finalized += 1; });
  assert.equal(result, true);
  assert.equal(finalized, 1);
});

test("does not let a stale request clear a newer active request", () => {
  const olderRequest = new AbortController();
  const newerRequest = new AbortController();
  let finalized = 0;
  const result = finalizeIfCurrentRequest(newerRequest, olderRequest, () => { finalized += 1; });
  assert.equal(result, false);
  assert.equal(finalized, 0);
});

test("does not finalize when no request controller exists", () => {
  let finalized = 0;
  assert.equal(finalizeIfCurrentRequest(null, null, () => { finalized += 1; }), false);
  assert.equal(finalized, 0);
});
