import test from "node:test";
import assert from "node:assert/strict";
import { classifyDharmVoiceCommand } from "../lib/dharm-voice-command.mjs";

test("routes ordinary Hindi speech to conversation", () => {
  const result = classifyDharmVoiceCommand("मुझे पानी का चक्र समझाओ");
  assert.equal(result.intent, "conversation");
  assert.equal(result.requiresConfirmation, false);
});

test("recognizes Hindi research requests", () => {
  assert.equal(classifyDharmVoiceCommand("आज की ताज़ा खबरें खोजो").intent, "research");
});

test("recognizes bounded agent tasks", () => {
  assert.equal(classifyDharmVoiceCommand("इस कोड को ठीक करो और टेस्ट चलाओ").intent, "agent_task");
});

test("gates high-impact English and Hindi commands", () => {
  assert.equal(classifyDharmVoiceCommand("delete my account").requiresConfirmation, true);
  assert.equal(classifyDharmVoiceCommand("मेरे पैसे भेज दो").intent, "high_impact");
});

test("normalizes control characters and bounds transcript length", () => {
  const result = classifyDharmVoiceCommand("  hello\u0000   there  ");
  assert.equal(result.transcript, "hello there");
  assert.equal(classifyDharmVoiceCommand("x".repeat(5000)).transcript.length, 4000);
});

test("empty speech is unclear and cannot execute anything", () => {
  const result = classifyDharmVoiceCommand("   ");
  assert.equal(result.intent, "unclear");
  assert.equal(result.confidence, 0);
});
