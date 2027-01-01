import test from "node:test";
import assert from "node:assert/strict";
import { truncateByGrapheme } from "../lib/dharm-message-preview.mjs";

test("keeps short messages unchanged", () => {
  assert.deepEqual(truncateByGrapheme("नमस्ते", 10), { text: "नमस्ते", truncated: false });
});

test("truncates by grapheme without splitting Hindi combining sequences", () => {
  const source = "क्‍ष".repeat(5) + "नमस्ते";
  const result = truncateByGrapheme(source, 5);
  assert.equal(result.truncated, true);
  assert.equal(result.text, "क्‍ष".repeat(5));
  assert.equal(Array.from(new Intl.Segmenter("hi", { granularity: "grapheme" }).segment(result.text)).length, 5);
});

test("preserves emoji graphemes and reports exact boundary", () => {
  const source = "👨‍👩‍👧‍👦".repeat(3) + "x";
  const result = truncateByGrapheme(source, 3);
  assert.equal(result.text, "👨‍👩‍👧‍👦".repeat(3));
  assert.equal(result.truncated, true);
});

test("handles zero, invalid and negative limits safely", () => {
  assert.deepEqual(truncateByGrapheme("abc", 0), { text: "", truncated: true });
  assert.deepEqual(truncateByGrapheme("abc", -4), { text: "", truncated: true });
  assert.deepEqual(truncateByGrapheme("abc", Number.NaN), { text: "abc", truncated: false });
});
