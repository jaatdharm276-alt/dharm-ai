export function truncateByGrapheme(value, limit = 900) {
  const text = String(value ?? "");
  const normalizedLimit = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 900;

  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    const segments = new Intl.Segmenter("hi", { granularity: "grapheme" }).segment(text);
    const parts = [];
    let count = 0;
    for (const item of segments) {
      if (count >= normalizedLimit) return { text: parts.join(""), truncated: true };
      parts.push(item.segment);
      count += 1;
    }
    return { text, truncated: false };
  }

  // Code-point fallback avoids splitting surrogate pairs on older runtimes.
  const parts = Array.from(text);
  return parts.length > normalizedLimit
    ? { text: parts.slice(0, normalizedLimit).join(""), truncated: true }
    : { text, truncated: false };
}
