import test from "node:test";
import assert from "node:assert/strict";
import { getDharmProjectFactsAnswer } from "../lib/dharm-project-facts.mjs";

test("answers architecture questions with verified project facts", () => {
  const answer = getDharmProjectFactsAnswer("Mujhe explain karke batao ki tumhe kisne banaya aur kaise banaya hai");
  assert.match(answer, /Dharmraj Jat/);
  assert.match(answer, /Next\.js 16/);
  assert.match(answer, /Groq API/);
  assert.match(answer, /Vercel/);
  assert.match(answer, /foundational LLM train/);
});

test("explicitly avoids claiming unsupported training and infrastructure", () => {
  const answer = getDharmProjectFactsAnswer("What is your technology stack?");
  assert.match(answer, /PyTorch\/DeepSpeed\/LoRA/);
  assert.match(answer, /AWS\/GCP/);
  assert.match(answer, /प्रमाणित नहीं होता/);
});

test("does not intercept ordinary questions", () => {
  assert.equal(getDharmProjectFactsAnswer("Hi, who are you?"), null);
  assert.equal(getDharmProjectFactsAnswer("What is 2 + 2?"), null);
  assert.equal(getDharmProjectFactsAnswer("Taj Mahal kisne banaya?"), null);
});
