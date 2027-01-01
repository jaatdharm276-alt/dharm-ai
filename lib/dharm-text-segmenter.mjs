const hindiGraphemeSegmenter = typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter("hi", { granularity: "grapheme" })
  : null;

/**
 * Split Hindi text into grapheme clusters without separating matras,
 * virama sequences, or conjunct consonants into independent spans.
 * If grapheme segmentation is unavailable, keep the string intact rather
 * than falling back to code-point splitting that can break Devanagari.
 */
export function segmentHindiText(value) {
  const text = String(value ?? "");
  if (!text) return [];
  if (!hindiGraphemeSegmenter) return [text];
  return Array.from(hindiGraphemeSegmenter.segment(text), (part) => part.segment);
}
