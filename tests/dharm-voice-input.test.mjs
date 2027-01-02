import test from "node:test";
import assert from "node:assert/strict";
import { createDharmVoiceInputAdapter } from "../lib/dharm-voice-input.mjs";

function createEnvironment({ startError } = {}) {
  const instances = [];
  class FakeRecognition {
    constructor() { instances.push(this); }
    start() {
      if (startError) throw Object.assign(new Error("blocked"), { name: startError });
      this.onstart?.();
    }
    stop() { this.onend?.(); }
    abort() { this.onend?.(); }
  }
  return { environment: { SpeechRecognition: FakeRecognition }, instances };
}

test("voice adapter uses push-to-talk recognition with explicit language", () => {
  const fake = createEnvironment();
  const states = [];
  const adapter = createDharmVoiceInputAdapter({
    environment: fake.environment,
    language: "hi-IN",
    onState: state => states.push(state),
  });
  assert.equal(adapter.supported, true);
  assert.equal(adapter.start().ok, true);
  assert.equal(fake.instances[0].lang, "hi-IN");
  assert.equal(fake.instances[0].continuous, false);
  assert.equal(fake.instances[0].interimResults, true);
  assert.deepEqual(states, ["listening"]);
  adapter.destroy();
});

test("voice adapter merges cumulative final hypotheses without duplicating text", () => {
  const fake = createEnvironment();
  const transcripts = [];
  const adapter = createDharmVoiceInputAdapter({
    environment: fake.environment,
    onTranscript: (delta, meta) => transcripts.push({ delta, transcript: meta.transcript }),
  });
  adapter.start();
  const recognition = fake.instances[0];
  recognition.onresult({ results: [{ isFinal: true, 0: { transcript: "नमस्ते" } }] });
  recognition.onresult({ results: [{ isFinal: true, 0: { transcript: "नमस्ते दुनिया" } }] });
  recognition.onresult({ results: [{ isFinal: true, 0: { transcript: "नमस्ते दुनिया" } }] });
  assert.deepEqual(transcripts, [
    { delta: "नमस्ते", transcript: "नमस्ते" },
    { delta: "दुनिया", transcript: "नमस्ते दुनिया" },
  ]);
  adapter.destroy();
});

test("voice adapter reports stop, abort and cleanup states", () => {
  const fake = createEnvironment();
  const states = [];
  const adapter = createDharmVoiceInputAdapter({
    environment: fake.environment,
    onState: state => states.push(state),
  });
  adapter.start();
  assert.equal(adapter.stop().ok, true);
  assert.equal(adapter.getState(), "idle");
  assert.equal(adapter.start().ok, true);
  assert.equal(adapter.abort().ok, true);
  adapter.destroy();
  assert.equal(adapter.start().reason, "adapter_destroyed");
  assert.deepEqual(states, ["listening", "transcribing", "idle", "listening", "idle", "idle"]);
});

test("voice adapter safely reports unsupported and microphone permission failures", () => {
  const unsupported = createDharmVoiceInputAdapter({ environment: {} });
  assert.equal(unsupported.supported, false);
  assert.equal(unsupported.start().reason, "unsupported");

  const fake = createEnvironment({ startError: "NotAllowedError" });
  const errors = [];
  const adapter = createDharmVoiceInputAdapter({
    environment: fake.environment,
    onError: error => errors.push(error),
  });
  assert.equal(adapter.start().ok, false);
  assert.deepEqual(errors, ["NotAllowedError"]);
  adapter.destroy();
});

test("voice adapter rejects overlapping sessions and normalizes invalid language", () => {
  const fake = createEnvironment();
  const adapter = createDharmVoiceInputAdapter({
    environment: fake.environment,
    language: "bad language",
  });
  assert.equal(adapter.start().ok, true);
  assert.equal(adapter.start().reason, "already_active");
  assert.equal(fake.instances[0].lang, "hi-IN");
  adapter.abort();
  assert.equal(adapter.start().ok, true);
  assert.equal(fake.instances.length, 2);
  adapter.destroy();
});
