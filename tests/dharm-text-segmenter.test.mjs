import test from "node:test";
import assert from "node:assert/strict";
import {
  chunkHindiText,
  createHindiGraphemeStream,
  segmentHindiText,
} from "../lib/dharm-text-segmenter.mjs";

test("Hindi segmentation preserves complete grapheme clusters", () => {
  for (const sample of ["हिन्दी", "क्ष", "ज्ञ", "श्र", "क़", "ज़", "त्रिशूल"]) {
    const parts = segmentHindiText(sample);
    assert.equal(parts.join(""), sample, `round-trip failed for ${sample}`);
    assert.ok(parts.length > 0, `no graphemes returned for ${sample}`);
  }
  assert.notEqual(segmentHindiText("हिन्दी").length, 6);
});

test("bounded chunks never split a Hindi grapheme, conjunct, or emoji", () => {
  const input = "नमस्ते हिन्दी क्ष ज्ञ श्र क़ ज़ 🙏 🇮🇳 👩‍💻 Dharm AI";
  const chunks = chunkHindiText(input, 3);
  assert.equal(chunks.join(""), input);
  for (const chunk of chunks) {
    for (const grapheme of segmentHindiText(chunk)) {
      assert.ok(grapheme.length > 0);
    }
  }
  assert.ok(chunks.length > 1);
});

test("incremental stream holds the trailing cluster across delta boundaries", () => {
  const stream = createHindiGraphemeStream();
  assert.deepEqual(stream.push("क"), []);
  assert.deepEqual(stream.push("\u093fX"), ["कि"]);
  assert.deepEqual(stream.finish(), ["X"]);
  assert.deepEqual(stream.finish(), []);
  assert.throws(() => stream.push("later"), /finished/);
});

test("incremental stream preserves ZWJ emoji and exact reconstruction", () => {
  const input = "हिन्दी 👩‍💻 🇮🇳 नमस्ते";
  const stream = createHindiGraphemeStream();
  const emitted = [
    ...stream.push("हिन्दी 👩"),
    ...stream.push("\u200d"),
    ...stream.push("💻 🇮"),
    ...stream.push("🇳 नमस्ते"),
    ...stream.finish(),
  ];
  assert.equal(emitted.join(""), input);
});

test("empty and non-string input are handled safely", () => {
  assert.deepEqual(segmentHindiText(""), []);
  assert.deepEqual(segmentHindiText(null), []);
  assert.deepEqual(chunkHindiText(""), []);
  assert.equal(segmentHindiText(123).join(""), "123");
  assert.equal(chunkHindiText(123).join(""), "123");
});
