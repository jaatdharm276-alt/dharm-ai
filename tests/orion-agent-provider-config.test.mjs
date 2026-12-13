import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("Agent accepts Gemini-only configuration because callModel supports Gemini fallback", async () => {
  const route = await readFile(new URL("../app/api/agent/route.js", import.meta.url), "utf8");
  assert.match(route, /if\s*\(!process\.env\.GROQ_API_KEY\s*&&\s*!process\.env\.GEMINI_API_KEY\)/);
  assert.match(route, /if \(!apiKey\)\s*\{\s*if \(process\.env\.GEMINI_API_KEY\) return callGeminiModel/);
});

test("Agent reports provider unavailable only when both supported provider keys are absent", async () => {
  const route = await readFile(new URL("../app/api/agent/route.js", import.meta.url), "utf8");
  const guard = route.match(/if\s*\(!process\.env\.GROQ_API_KEY[\s\S]{0,140}?\n\s*\}/);
  assert.ok(guard, "Agent provider configuration guard must exist");
  assert.match(guard[0], /!process\.env\.GEMINI_API_KEY/);
});
