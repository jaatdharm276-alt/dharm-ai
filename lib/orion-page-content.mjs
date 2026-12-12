/**
 * Extract document-level headings before page chrome is stripped.
 * Many government portals render the useful title inside <title>/<h1>
 * while placing it in <header>, which the body-text sanitizer removes.
 */
function decodeEntities(value) {
  return String(value || "")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

export function extractPageHeadingText(html) {
  const source = String(html || "");
  const headings = [...source.matchAll(/<(title|h1)\b[^>]*>([\s\S]*?)<\/\1>/gi)]
    .map((match) => decodeEntities(match[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")).trim())
    .filter(Boolean);
  return [...new Set(headings)].slice(0, 4).join(" ").slice(0, 600);
}
