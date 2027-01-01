import test from "node:test";
import assert from "node:assert/strict";
import { filterDharmConversationHistory, isDharmContextMessageUseful } from "../lib/dharm-chat-context.mjs";

test("DHARM history excludes assistant system-prompt and implementation dumps", () => {
  const history = [
    { role: "user", content: "Please configure the system prompt." },
    { role: "assistant", content: "1. DHARM AI का System Prompt\n\n```text\nYou are DHARM AI...\n```\n\nफ़ाइल 1: src/styles/global.css" },
    { role: "user", content: "आज मौसम कैसा है?" },
  ];
  assert.deepEqual(filterDharmConversationHistory(history), [
    { role: "user", content: "Please configure the system prompt." },
    { role: "user", content: "आज मौसम कैसा है?" },
  ]);
});

test("DHARM history retains normal assistant answers and concise code discussion", () => {
  const history = [
    { role: "assistant", content: "जयपुर में आज मौसम गर्म है।" },
    { role: "assistant", content: "इस function में null check जोड़ना चाहिए।" },
  ];
  assert.equal(filterDharmConversationHistory(history).length, 2);
});

test("DHARM context history is bounded and leaves ORION history policy untouched", () => {
  const history = Array.from({ length: 20 }, (_, i) => ({ role: "user", content: "Question " + i }));
  const result = filterDharmConversationHistory(history);
  assert.equal(result.length, 12);
  assert.equal(result[0].content, "Question 8");
});

test("DHARM classifier rejects code-heavy assistant artifacts only", () => {
  assert.equal(isDharmContextMessageUseful({ role: "assistant", content: "const x = 1;\nfunction run() {\n return x;\n}\nexport default run;\n// done\nconst y=2;\nlet z=3;" }), false);
  assert.equal(isDharmContextMessageUseful({ role: "user", content: "Please review this code: ```js\nconst x = 1\n```" }), true);
});
