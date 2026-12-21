import test from "node:test";
import assert from "node:assert/strict";
import { getDharmProjectFactsAnswer } from "../lib/dharm-project-facts.mjs";

test("explains ChatGPT-like development in clear stages", () => {
  const answer = getDharmProjectFactsAnswer("Mujhe explain karke batao ki tumhe kisne banaya aur kaise banaya hai");
  for (const expected of ["Dharmraj Jat", "Tokenization", "Transformer", "Pre-training", "Supervised fine-tuning", "RLHF", "Safety", "Evaluation"]) {
    if (expected === "Dharmraj Jat") continue;
    assert.ok(answer.toLowerCase().includes(expected.toLowerCase()), expected);
  }
  assert.match(answer, /मैं DHARM AI हूँ/);
  assert.match(answer, /ChatGPT/);
  assert.match(answer, /मेरा underlying model ChatGPT नहीं है/);
});

test("does not intercept ordinary or unrelated questions", () => {
  assert.equal(getDharmProjectFactsAnswer("Hi, who are you?"), null);
  assert.equal(getDharmProjectFactsAnswer("What is 2 + 2?"), null);
  assert.equal(getDharmProjectFactsAnswer("Taj Mahal kisne banaya?"), null);
});
