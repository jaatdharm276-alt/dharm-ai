const TRANSITIONS = Object.freeze({
  created: new Set(["planning", "cancelled", "failed"]),
  planning: new Set(["running", "cancelled", "failed"]),
  running: new Set(["verifying", "cancelled", "failed"]),
  verifying: new Set(["completed", "cancelled", "failed"]),
  completed: new Set(),
  cancelled: new Set(),
  failed: new Set(),
});
const TERMINAL = new Set(["completed", "cancelled", "failed"]);
const ID_PATTERN = /^[A-Za-z0-9_-]{16,80}$/;

function safeText(value, limit = 240) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, limit);
}

export function createAgentTaskLifecycle({ runId, now = Date.now, onEvent, initialSequence = 0 } = {}) {
  if (typeof runId !== "string" || !ID_PATTERN.test(runId)) {
    throw new TypeError("A valid runId is required.");
  }
  if (typeof now !== "function") throw new TypeError("now must be a function.");
  if (!Number.isSafeInteger(initialSequence) || initialSequence < 0 || initialSequence > 499) {
    throw new TypeError("initialSequence must be an integer from 0 to 499.");
  }
  if (onEvent !== undefined && typeof onEvent !== "function") {
    throw new TypeError("onEvent must be a function.");
  }

  let state = "created";
  let terminalEventEmitted = false;
  let sequence = initialSequence;
  const events = [];

  function snapshot() {
    return Object.freeze({
      runId,
      state,
      terminal: TERMINAL.has(state),
      sequence,
      events: Object.freeze(events.slice()),
    });
  }

  function transition(nextState, detail = "") {
    if (typeof nextState !== "string" || !Object.hasOwn(TRANSITIONS, nextState)) {
      return { ok: false, reason: "invalid_state", snapshot: snapshot() };
    }
    if (TERMINAL.has(state)) {
      return { ok: false, reason: "task_already_terminal", snapshot: snapshot() };
    }
    if (!TRANSITIONS[state].has(nextState)) {
      return { ok: false, reason: "invalid_transition", snapshot: snapshot() };
    }
    if (TERMINAL.has(nextState) && terminalEventEmitted) {
      return { ok: false, reason: "terminal_event_already_emitted", snapshot: snapshot() };
    }

    let timestamp;
    try { timestamp = now(); } catch {
      return { ok: false, reason: "clock_unavailable", snapshot: snapshot() };
    }
    if (!Number.isFinite(timestamp) || timestamp < 0) {
      return { ok: false, reason: "invalid_timestamp", snapshot: snapshot() };
    }

    state = nextState;
    sequence += 1;
    const event = Object.freeze({
      runId,
      sequence,
      type: TERMINAL.has(nextState) ? "done" : "status",
      state: nextState,
      detail: safeText(detail),
      timestamp,
    });
    events.push(event);
    if (TERMINAL.has(nextState)) terminalEventEmitted = true;
    try { onEvent?.(event); } catch {
      // Observability callbacks must never change task correctness.
    }
    return { ok: true, event, snapshot: snapshot() };
  }

  return Object.freeze({
    snapshot,
    transition,
    cancel: (detail = "Cancelled by caller") => transition("cancelled", detail),
    fail: (detail = "Task failed") => transition("failed", detail),
    complete: (detail = "Task completed") => transition("completed", detail),
  });
}
