import test from "node:test";
import assert from "node:assert/strict";
import { getDharmProjectFactsAnswer } from "../lib/dharm-project-facts.mjs";

test("explains modern AI development without external brand names", () => {
  const answer = getDharmProjectFactsAnswer("Mujhe explain karke batao ki tumhe kisne banaya aur kaise banaya hai");
  for (const expected of ["Tokenization", "Transformer", "Pre-training", "Supervised fine-tuning", "RLHF", "Safety", "Evaluation"]) {
    assert.ok(answer.toLowerCase().includes(expected.toLowerCase()), expected);
  }
  assert.match(answer, /मैं DHARM AI हूँ/);
  assert.doesNotMatch(answer, /OpenAI|ChatGPT|GPT|Gemini|Claude|Grok|DeepSeek|Llama|Mistral/i);
});

test("does not intercept ordinary or unrelated questions", () => {
  assert.equal(getDharmProjectFactsAnswer("Hi, who are you?"), null);
  assert.equal(getDharmProjectFactsAnswer("What is 2 + 2?"), null);
  assert.equal(getDharmProjectFactsAnswer("Taj Mahal kisne banaya?"), null);
});
