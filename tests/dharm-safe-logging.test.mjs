import test from "node:test";
import assert from "node:assert/strict";
import { safeErrorMetadata } from "../lib/dharm-safe-logging.mjs";

test("safe error metadata never includes message, stack, URL, or credentials", () => {
  const result = safeErrorMetadata({
    name: "FetchError",
    status: 502,
    message: "Authorization: Bearer secret-token api_key=private https://example.com/?token=secret",
    stack: "sensitive stack",
    cause: { message: "nested secret" },
  });
  assert.deepEqual(result, { name: "FetchError", status: 502 });
  assert.equal(JSON.stringify(result).includes("secret"), false);
  assert.equal(JSON.stringify(result).includes("example.com"), false);
});

test("safe error metadata bounds arbitrary error names and status values", () => {
  assert.deepEqual(safeErrorMetadata({ name: "Bad Name", status: 999 }), { name: "Error" });
  assert.deepEqual(safeErrorMetadata({ name: "AbortError", status: 499 }), { name: "AbortError", status: 499 });
});
