import test from "node:test";
import assert from "node:assert/strict";
import { DHARM_SYSTEM_PROMPT } from "../lib/dharm-system-prompt.mjs";

test("DHARM system prompt requires direct, precise, respectful answers", () => {
  assert.match(DHARM_SYSTEM_PROMPT, /Answer only what the user asked, directly and accurately/u);
  assert.match(DHARM_SYSTEM_PROMPT, /Never insult, demean, stereotype, or discriminate/u);
});

test("DHARM system prompt forbids fabricated shlokas and references", () => {
  assert.match(DHARM_SYSTEM_PROMPT, /Never fabricate facts, statistics, quotations, shlokas/u);
  assert.match(DHARM_SYSTEM_PROMPT, /Provide a shloka or reference only when its wording and source are known accurately/u);
});

test("DHARM system prompt includes India crisis support and immediate safety", () => {
  assert.match(DHARM_SYSTEM_PROMPT, /emergency assistance is available at 112/u);
  assert.match(DHARM_SYSTEM_PROMPT, /Tele-MANAS mental-health support at 14416/u);
  assert.match(DHARM_SYSTEM_PROMPT, /whether\\s+the person is in immediate danger/u);
});

test("DHARM system prompt forbids artificial Devanagari spacing", () => {
  assert.match(DHARM_SYSTEM_PROMPT, /do not insert artificial spaces between/u);
});
