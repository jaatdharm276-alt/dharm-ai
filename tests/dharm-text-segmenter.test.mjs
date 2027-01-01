import test from "node:test";
import assert from "node:assert/strict";
import { segmentHindiText } from "../lib/dharm-text-segmenter.mjs";

test("Hindi grapheme segmentation keeps matras and conjuncts together", () => {
  const parts = segmentHindiText("हिन्दी");
  assert.equal(parts.join(""), "हिन्दी");
  assert.notEqual(parts.length, 6);
  assert.ok(parts.length >= 1 && parts.length <= 3);
});

test("Hindi grapheme segmentation preserves mixed text and emoji", () => {
  const text = "नमस्ते Dharm AI 🙏";
  assert.equal(segmentHindiText(text).join(""), text);
});

test("empty and non-string input are handled safely", () => {
  assert.deepEqual(segmentHindiText(""), []);
  assert.deepEqual(segmentHindiText(null), []);
  assert.equal(segmentHindiText(123).join(""), "123");
});
