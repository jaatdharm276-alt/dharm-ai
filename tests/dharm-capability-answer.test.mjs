import test from "node:test";
import assert from "node:assert/strict";
import { getDharmCapabilitiesAnswer } from "../lib/dharm-capability-answer.mjs";

test("answers DHARM capability questions from the live server capability registry", () => {
  const answer = getDharmCapabilitiesAnswer("तुम्हारी सभी उपलब्ध capabilities क्या हैं?");
  assert.match(answer, /सामान्य बातचीत और लेखन/u);
  assert.match(answer, /लाइव वेब रिसर्च/u);
  assert.match(answer, /GitHub निरीक्षण/u);
  assert.match(answer, /read-only/u);
  assert.match(answer, /अभी उपलब्ध नहीं/u);
});

test("does not claim remote code execution when the owner has not enabled it", () => {
  const previous = process.env.DHARM_ENABLE_CODE_EXECUTION;
  delete process.env.DHARM_ENABLE_CODE_EXECUTION;
  try {
    const answer = getDharmCapabilitiesAnswer("DHARM AI क्या-क्या कर सकता है?");
    assert.match(answer, /कोड चलाना:\*\* अभी बंद है/u);
  } finally {
    if (previous === undefined) delete process.env.DHARM_ENABLE_CODE_EXECUTION;
    else process.env.DHARM_ENABLE_CODE_EXECUTION = previous;
  }
});

test("does not intercept unrelated questions", () => {
  assert.equal(getDharmCapabilitiesAnswer("भारत की राजधानी क्या है?"), null);
});
