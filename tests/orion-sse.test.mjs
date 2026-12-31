import test from "node:test";
import assert from "node:assert/strict";
import { consumeSseBuffer } from "../lib/orion-sse.mjs";

test("parses complete LF frames and preserves an incomplete trailing frame", () => {
  const events = [];
  const remainder = consumeSseBuffer(
    'data: {"choices":[{"delta":{"content":"hello"}}]}\n\n' +
    'data: {"orion_status":{"detail":"Searching"}}',
    (event) => events.push(event)
  );
  assert.equal(events.length, 1);
  assert.equal(events[0].choices[0].delta.content, "hello");
  assert.match(remainder, /Searching/);
});

test("parses CRLF frames and multiline data fields", () => {
  const events = [];
  consumeSseBuffer(
    'data: {"orion_status":\r\ndata: {"detail":"Searching"}}\r\n\r\n',
    (event) => events.push(event)
  );
  assert.deepEqual(events, [{ orion_status: { detail: "Searching" } }]);
});

test("flushes a final unterminated frame and ignores DONE and malformed frames", () => {
  const events = [];
  consumeSseBuffer(
    'data: [DONE]\n\ndata: not-json',
    (event) => events.push(event),
    { flush: true }
  );
  assert.deepEqual(events, []);

  consumeSseBuffer(
    'data: {"orion_status":{"detail":"Complete"}}',
    (event) => events.push(event),
    { flush: true }
  );
  assert.deepEqual(events, [{ orion_status: { detail: "Complete" } }]);
});

test("handles a frame split across arbitrary network chunks", () => {
  const events = [];
  let buffer = consumeSseBuffer('data: {"orion_', (event) => events.push(event));
  buffer = consumeSseBuffer(buffer + 'status":{"detail":"Working"}}\n', (event) => events.push(event));
  buffer = consumeSseBuffer(buffer + '\n', (event) => events.push(event));
  assert.deepEqual(events, [{ orion_status: { detail: "Working" } }]);
});
