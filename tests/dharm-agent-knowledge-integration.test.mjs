import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("DHARM Agent mode loads tenant-scoped knowledge retrieval and citation instructions", async () => {
  const source = await readFile(new URL("../app/api/agent/route.js", import.meta.url), "utf8");
  assert.match(source, /resolveDharmKnowledgeContext/);
  assert.match(source, /buildDharmKnowledgeInstruction/);
  assert.match(source, /const knowledge = isDharm\s*\? await resolveDharmKnowledgeContext\(request, message\)/);
  assert.match(source, /knowledgeInstruction,/);
  assert.match(source, /const isDharm = brand === "DHARM AI"/);
});

test("ORION Agent mode does not receive DHARM tenant knowledge context", async () => {
  const source = await readFile(new URL("../app/api/agent/route.js", import.meta.url), "utf8");
  assert.match(source, /: \{ context: "", sources: \[\] \}/);
});
