import test from "node:test";
import assert from "node:assert/strict";
import { createAgentTaskLifecycle } from "../lib/dharm-agent-task-lifecycle.mjs";

const RUN_ID = "run_1234567890123456";

test("enforces the successful task lifecycle and emits one terminal event", () => {
  const observed = [];
  const lifecycle = createAgentTaskLifecycle({
    runId: RUN_ID,
    now: () => 1234,
    onEvent: event => observed.push(event),
  });
  assert.equal(lifecycle.snapshot().state, "created");
  assert.equal(lifecycle.transition("planning").ok, true);
  assert.equal(lifecycle.transition("running").ok, true);
  assert.equal(lifecycle.transition("verifying").ok, true);
  const completed = lifecycle.complete("Verified");
  assert.equal(completed.ok, true);
  assert.equal(completed.event.type, "done");
  assert.equal(lifecycle.snapshot().terminal, true);
  assert.equal(observed.filter(event => event.type === "done").length, 1);
  assert.equal(lifecycle.cancel().reason, "task_already_terminal");
});

test("rejects skipped and backward transitions", () => {
  const lifecycle = createAgentTaskLifecycle({ runId: RUN_ID });
  assert.equal(lifecycle.transition("running").reason, "invalid_transition");
  assert.equal(lifecycle.transition("planning").ok, true);
  assert.equal(lifecycle.transition("created").reason, "invalid_transition");
});

test("supports cancellation and failure from active states", () => {
  const cancelled = createAgentTaskLifecycle({ runId: RUN_ID });
  assert.equal(cancelled.transition("planning").ok, true);
  assert.equal(cancelled.cancel().snapshot.state, "cancelled");
  assert.equal(cancelled.complete().reason, "task_already_terminal");

  const failed = createAgentTaskLifecycle({ runId: RUN_ID });
  assert.equal(failed.transition("planning").ok, true);
  assert.equal(failed.fail("provider unavailable").snapshot.state, "failed");
});

test("rejects invalid identifiers, timestamps and unknown states", () => {
  assert.throws(() => createAgentTaskLifecycle({ runId: "short" }), TypeError);
  const invalidClock = createAgentTaskLifecycle({ runId: RUN_ID, now: () => NaN });
  assert.equal(invalidClock.transition("planning").reason, "invalid_timestamp");
  const lifecycle = createAgentTaskLifecycle({ runId: RUN_ID });
  assert.equal(lifecycle.transition("unknown").reason, "invalid_state");
});

test("observer exceptions cannot corrupt task state", () => {
  const lifecycle = createAgentTaskLifecycle({
    runId: RUN_ID,
    onEvent: () => { throw new Error("telemetry unavailable"); },
  });
  assert.equal(lifecycle.transition("planning").ok, true);
  assert.equal(lifecycle.snapshot().state, "planning");
});

test("event sequence is monotonic and details are sanitized", () => {
  const lifecycle = createAgentTaskLifecycle({ runId: RUN_ID, now: () => 7 });
  lifecycle.transition("planning", "safe\u0000 detail");
  lifecycle.transition("running");
  lifecycle.transition("verifying");
  const done = lifecycle.complete();
  assert.deepEqual(lifecycle.snapshot().events.map(event => event.sequence), [1, 2, 3, 4]);
  assert.equal(done.event.detail, "Task completed");
  assert.equal(done.event.timestamp, 7);
});


test("durable lifecycle continues sequence after the database-created event", () => {
  const lifecycle = createAgentTaskLifecycle({ runId: RUN_ID, initialSequence: 1 });
  const planning = lifecycle.transition("planning", "Planning");
  const running = lifecycle.transition("running", "Running");
  const verifying = lifecycle.transition("verifying", "Verifying");
  const completed = lifecycle.complete("Verified");
  assert.deepEqual(
    [planning.event.sequence, running.event.sequence, verifying.event.sequence, completed.event.sequence],
    [2, 3, 4, 5],
  );
});

test("rejects invalid persisted sequence offsets", () => {
  assert.throws(() => createAgentTaskLifecycle({ runId: RUN_ID, initialSequence: -1 }), TypeError);
  assert.throws(() => createAgentTaskLifecycle({ runId: RUN_ID, initialSequence: 1.5 }), TypeError);
});
