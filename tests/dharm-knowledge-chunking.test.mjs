import test from "node:test";
import assert from "node:assert/strict";
import { chunkKnowledgeText } from "../lib/dharm-knowledge-store.mjs";

test("knowledge chunking keeps each chunk within the configured maximum", () => {
  const source = Array.from({ length: 1800 }, (_, index) => `Paragraph ${index}. Evidence remains tenant scoped.`).join("\n\n");
  const chunks = chunkKnowledgeText(source, 1800);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every(chunk => chunk.length <= 1800));
  assert.ok(chunks.every(chunk => chunk.trim().length > 0));
  assert.ok(chunks.join("\n").includes("Paragraph 0."));
  assert.ok(chunks.join("\n").includes("Paragraph 1799."));
});

test("knowledge chunking rejects invalid chunk sizes and empty input", () => {
  assert.throws(() => chunkKnowledgeText("valid text", 499), /between 500 and 6000/);
  assert.throws(() => chunkKnowledgeText("valid text", 6001), /between 500 and 6000/);
  assert.throws(() => chunkKnowledgeText("   "), /empty/);
});

test("knowledge chunking rejects documents that exceed the hard character limit", () => {
  assert.throws(() => chunkKnowledgeText("x".repeat(250001)), /250,000 character limit/);
});
