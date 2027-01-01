const hindiGraphemeSegmenter = typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter("hi", { granularity: "grapheme" })
  : null;

/**
 * Return extended grapheme clusters. Never fall back to code-point splitting:
 * without Intl.Segmenter, the only universally safe chunk is the full string.
 */
export function segmentHindiText(value) {
  const text = String(value ?? "");
  if (!text) return [];
  if (!hindiGraphemeSegmenter) return [text];
  return Array.from(hindiGraphemeSegmenter.segment(text), (part) => part.segment);
}

/**
 * Pack complete grapheme clusters into bounded streaming chunks. The limit is
 * measured in Unicode code points; an individual cluster may exceed it.
 */
export function chunkHindiText(value, maxCodePoints = 72) {
  const text = String(value ?? "");
  if (!text) return [];
  const limit = Number.isSafeInteger(maxCodePoints) && maxCodePoints > 0 ? maxCodePoints : 72;
  const graphemes = segmentHindiText(text);
  if (!hindiGraphemeSegmenter) return [text];

  const chunks = [];
  let current = "";
  let size = 0;
  for (const grapheme of graphemes) {
    const graphemeSize = Array.from(grapheme).length;
    if (current && size + graphemeSize > limit) {
      chunks.push(current);
      current = "";
      size = 0;
    }
    current += grapheme;
    size += graphemeSize;
  }
  if (current) chunks.push(current);
  return chunks;
}

/**
 * Incremental grapheme-safe stream packer. It withholds the final cluster until
 * the next delta arrives because a later delta may begin with a combining mark,
 * variation selector, ZWJ, or regional-indicator continuation.
 */
export function createHindiGraphemeStream() {
  let pending = "";
  let finished = false;
  return {
    push(value) {
      if (finished) throw new Error("Cannot push after grapheme stream is finished");
      pending += String(value ?? "");
      if (!hindiGraphemeSegmenter) return [];
      const parts = segmentHindiText(pending);
      pending = parts.pop() ?? "";
      return parts;
    },
    finish() {
      if (finished) return [];
      finished = true;
      const tail = pending;
      pending = "";
      return tail ? [tail] : [];
    },
  };
}
