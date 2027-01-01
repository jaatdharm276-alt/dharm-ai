import test from "node:test";
import assert from "node:assert/strict";
import { RESPONSE_QUALITY_INSTRUCTION } from "../lib/response-quality.mjs";
import { readFile } from "node:fs/promises";

test("shared answer quality contract covers clarity, completeness, evidence and verification", () => {
  for (const phrase of [
    "ANSWER THE ACTUAL QUESTION",
    "BE CLEAR AND TEACH WELL",
    "CALIBRATE DETAIL TO THE TASK",
    "FACTS, SOURCES, AND UNCERTAINTY",
    "EXECUTION AND VERIFICATION",
    "FINAL SELF-CHECK BEFORE RESPONDING",
    "Match the user's language",
    "Never invent a source",
    "Do not say",
    "Keep private chain-of-thought hidden",
  ]) assert.ok(RESPONSE_QUALITY_INSTRUCTION.includes(phrase), phrase);
});

test("both Chat brands and the shared Agent route load the same quality contract", async () => {
  const chat = await readFile(new URL("../app/api/chat/route.js", import.meta.url), "utf8");
  const agent = await readFile(new URL("../app/api/agent/route.js", import.meta.url), "utf8");
  assert.ok(chat.includes('import { RESPONSE_QUALITY_INSTRUCTION }'));
  assert.ok(chat.includes("${RESPONSE_QUALITY_INSTRUCTION}"));
  assert.ok(chat.includes("buildDharmSystemPrompt") && chat.includes("RESPONSE_QUALITY_INSTRUCTION"));
  assert.ok(agent.includes('import { RESPONSE_QUALITY_INSTRUCTION }'));
  assert.ok(agent.includes("RESPONSE_QUALITY_INSTRUCTION,"));
});
