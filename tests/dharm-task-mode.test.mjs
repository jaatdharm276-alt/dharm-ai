import test from "node:test";
import assert from "node:assert/strict";
import { selectDharmTaskMode } from "../lib/dharm-task-mode.mjs";

test("keeps greetings and ordinary questions in Chat mode", () => {
  for (const message of ["नमस्ते", "तुम्हारे बारे में बताओ", "पानी का रासायनिक सूत्र क्या है?", "एक छोटी कहानी सुनाओ"]) {
    assert.equal(selectDharmTaskMode(message), "chat", message);
  }
});

test("automatically selects Agent for live, research and operational tasks", () => {
  for (const message of ["आज की live news बताओ", "भारत का आज का मौसम क्या है?", "GitHub PR #125 का audit करो", "मेरे app का production deployment verify करो"]) {
    assert.equal(selectDharmTaskMode(message), "agent", message);
  }
});

test("selects Agent for explicit multi-step implementation work", () => {
  assert.equal(selectDharmTaskMode("पूरे project को शुरू से अंत तक implement करो, tests के साथ और production-ready बनाओ"), "agent");
});

test("does not classify an empty message", () => {
  assert.equal(selectDharmTaskMode("  "), "chat");
});


test("automatically routes complex Hindi and English tasks to Agent without a manual mode choice", () => {
  for (const message of [
    "Please audit my repository and fix the security issue, then run tests",
    "Compare these three architectures and explain trade-offs with sources",
    "मेरे ऐप का ऑडिट करो, समस्या का कारण ढूँढो और टेस्ट के साथ ठीक करो",
    "इस विषय पर रिसर्च करो और भरोसेमंद स्रोतों से पुष्टि करो",
  ]) assert.equal(selectDharmTaskMode(message), "agent", message);
});
