import test from "node:test";
import assert from "node:assert/strict";
import {
  createDharmVoiceOutputAdapter,
  detectDharmSpeechLanguage,
  normalizeDharmSpeechText,
} from "../lib/dharm-voice-output.mjs";

function createEnvironment() {
  const spoken = [];
  const environment = {
    navigator: { language: "hi-IN" },
    speechSynthesis: {
      speak(utterance) { spoken.push(utterance); utterance.onstart?.(); },
      cancel() {},
    },
    SpeechSynthesisUtterance: class {
      constructor(text) { this.text = text; }
    },
  };
  return { environment, spoken };
}

test("detects Hindi output from Devanagari and preserves fallback for English", () => {
  assert.equal(detectDharmSpeechLanguage("नमस्ते दुनिया", "en-IN"), "hi-IN");
  assert.equal(detectDharmSpeechLanguage("Hello world", "en-IN"), "en-IN");
  assert.equal(detectDharmSpeechLanguage("plain text", "bad language"), "en-US");
});

test("speech normalization removes code blocks and URLs and bounds output", () => {
  const normalized = normalizeDharmSpeechText("उत्तर **ठीक** है https://example.com ```js\nsecret()\n```");
  assert.equal(normalized.includes("https://"), false);
  assert.equal(normalized.includes("secret()"), false);
  assert.equal(normalizeDharmSpeechText("Run `dangerousCode()` now").includes("dangerousCode"), false);
  assert.equal(normalized.includes("उत्तर"), true);
  assert.equal(normalizeDharmSpeechText("x".repeat(7000)).length, 6000);
  assert.equal(normalizeDharmSpeechText("   "), "");
});

test("voice output speaks only normalized text and reports playback states", () => {
  const fake = createEnvironment();
  const states = [];
  const adapter = createDharmVoiceOutputAdapter({
    environment: fake.environment,
    onState: state => states.push(state),
  });
  assert.equal(adapter.supported, true);
  assert.equal(adapter.speak("नमस्ते https://example.com", { language: "hi-IN" }).ok, true);
  assert.equal(fake.spoken.length, 1);
  assert.equal(fake.spoken[0].text.includes("https://"), false);
  assert.equal(fake.spoken[0].lang, "hi-IN");
  assert.equal(fake.spoken[0].rate, 1);
  fake.spoken[0].onend?.();
  assert.deepEqual(states, ["speaking", "idle"]);
});

test("voice output can be stopped, rejects empty text and is safe after destroy", () => {
  const fake = createEnvironment();
  const states = [];
  const adapter = createDharmVoiceOutputAdapter({
    environment: fake.environment,
    onState: state => states.push(state),
  });
  assert.equal(adapter.speak("A response").ok, true);
  assert.equal(adapter.stop().ok, true);
  assert.equal(adapter.speak("   ").reason, "empty_text");
  adapter.destroy();
  assert.equal(adapter.speak("after destroy").reason, "unsupported");
  assert.equal(adapter.stop().reason, "unavailable");
  assert.deepEqual(states, ["speaking", "cancelled", "idle"]);
});

test("unsupported environments fail closed without throwing", () => {
  const adapter = createDharmVoiceOutputAdapter({ environment: {} });
  assert.equal(adapter.supported, false);
  assert.equal(adapter.speak("hello").reason, "unsupported");
  assert.equal(adapter.stop().reason, "unavailable");
  adapter.destroy();
});
