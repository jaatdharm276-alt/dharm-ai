import { filterRelevantAgentSources } from "./orion-agent-evidence.mjs";

function cleanText(value, limit = 700) {
  return String(value ?? "").replace(/\s+/g, " ").trim().slice(0, limit);
}


function decodeHtmlEntities(value) {
  return String(value ?? "")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&#x0*27;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const point = Number(code);
      return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : " ";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => {
      const point = Number.parseInt(code, 16);
      return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : " ";
    });
}

function cleanExcerpt(value, title = "") {
  let text = decodeHtmlEntities(value)
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const headline = cleanText(title, 220);
  if (headline && text.toLowerCase().startsWith(headline.toLowerCase())) {
    text = text.slice(headline.length).replace(/^[\s:|–—-]+/, "").trim();
  }
  const cssStart = text.search(/(?:background(?:-[a-z-]+)?|border(?:-[a-z-]+)?|font(?:-[a-z-]+)?|margin|padding|display|position|box-shadow|line-height|text-align)\s*:/i);
  if (cssStart >= 0) text = text.slice(0, cssStart).trim();
  const boilerplate = /\b(?:you are logged in|loading(?:\.{0,3})|logout|log out|subscribe now|you don.t have any active subscription|subscribed with another email|sign in to continue|accept cookies|cookie preferences|advertisement|read more|click here)\b/i;
  const stop = text.search(boilerplate);
  if (stop >= 0) text = text.slice(0, stop).trim();
  const segments = text.split(/(?<=[.!?।])\s+/u);
  const seen = new Set();
  const unique = segments.filter((segment) => {
    const key = segment.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return unique.join(" ").slice(0, 300);
}

function summarizeResult(name, result) {
  if (result == null) return "";
  if (typeof result === "string" || typeof result === "number" || typeof result === "boolean") {
    return cleanText(result);
  }
  if (name === "search_web") {
    const sources = Array.isArray(result.results) ? result.results : [];
    const lines = sources.slice(0, 10).map((source) => {
      const title = cleanText(source?.title || source?.name || "Web source", 180);
      const url = cleanText(source?.url, 500);
      const snippet = cleanText(source?.content || source?.snippet || source?.description, 320);
      return "- " + title + (url.startsWith("https://") || url.startsWith("http://") ? ": " + url : "") + (snippet ? "\n  " + snippet : "");
    });
    if (lines.length) return "Search returned " + sources.length + " source(s):\n" + lines.join("\n");
    const failure = cleanText(result.message || result.error || "Search returned no usable sources.");
    return "वेब खोज से कोई सत्यापित स्रोत नहीं मिला। " + failure;
  }
  const preferred = ["result", "value", "answer", "summary", "message", "current", "timezone", "error"];
  const parts = preferred.filter((key) => result[key] !== undefined && result[key] !== null)
    .map((key) => key + ": " + cleanText(result[key], 300));
  if (parts.length) return parts.join("; ");
  return "The tool completed, but its structured result is not suitable for a user-facing summary.";
}

export function buildPartialRecoveryAnswer({ draft = "", toolResults = [], failureStage = "agent", brand = "ORION", objective = "", verificationDiagnostic = null } = {}) {
  const partials = Array.isArray(toolResults)
    ? toolResults.filter((item) => item && typeof item.name === "string" && item.result !== undefined).slice(-8)
    : [];
  const product = brand === "DHARM AI" ? "DHARM AI" : "ORION";
  const note = `आंशिक परिणाम: ${product} सभी Agent चरण पूरे नहीं कर पाया। Verification पूरी न होने के कारण संभावित अप्रमाणित दावों वाला ड्राफ्ट सुरक्षित रूप से दिखाया नहीं गया है।`;
  if (partials.length) {
    const lines = partials.map(({ name, result }) => {
      if (name === "search_web") {
        const sources = filterRelevantAgentSources(Array.isArray(result?.results) ? result.results : [], objective);
        const links = sources.slice(0, 10).map((source) => {
          const title = cleanText(source?.title || "Web source", 180);
          const url = cleanText(source?.url, 500);
          if (!url.startsWith("https://")) return "";
          const published = cleanText(source?.publishedAt || source?.published_at || source?.publishedDate || source?.date || "", 80);
          const excerpt = cleanExcerpt(source?.snippet || source?.description || source?.content || "", title);
          return [
            "- **" + title + "**",
            published ? "  प्रकाशन समय (स्रोत द्वारा दिया गया): " + published : "  प्रकाशन समय उपलब्ध नहीं है।",
            excerpt ? "  स्रोत का अंश (स्वतंत्र रूप से सत्यापित नहीं): " + excerpt : "  स्रोत का विवरण उपलब्ध नहीं है; मूल लेख खोलकर जाँचें।",
            "  लिंक: " + url,
          ].join("\n");
        }).filter(Boolean);
        if (links.length) return "वेब खोज से मिले स्रोत (शीर्षक/समय/अंश publisher metadata से हैं; इन्हें स्वतंत्र रूप से सत्यापित तथ्य न मानें):\n" + links.join("\n\n");
        const reason = cleanText(result?.error || result?.message || "कोई उपयोगी स्रोत नहीं मिला।");
        return "वेब खोज पूरी नहीं हो सकी: " + reason;
      }
      const summary = summarizeResult(name, result);
      return summary ? "- " + name + ":\n  " + summary : "";
    }).filter(Boolean);
    if (!lines.length) {
      return product + " " + failureStage + " चरण पूरा नहीं कर पाया। कोई उपयोगी परिणाम उपलब्ध नहीं है; कृपया बाद में दोबारा प्रयास करें।";
    }
    const diagnosticLine = verificationDiagnostic && typeof verificationDiagnostic === "object"
      ? "\n\nVerification diagnostic: " + cleanText([
          verificationDiagnostic.kind || "verification",
          verificationDiagnostic.code || "",
          verificationDiagnostic.status ? "HTTP " + verificationDiagnostic.status : "",
          verificationDiagnostic.verdict ? "verdict " + verificationDiagnostic.verdict : "",
        ].filter(Boolean).join(" — "), 240)
      : "";
    return product + " " + failureStage + " चरण पूरा नहीं कर पाया। अब तक मिले प्रासंगिक परिणाम:\n\n" + lines.join("\n\n") + "\n\n" + note + diagnosticLine + " कृपया शेष काम पूरा करने के लिए दोबारा प्रयास करें।";
  }
  return product + " इस अनुरोध को पूरा नहीं कर पाया क्योंकि Agent का एक चरण विफल हुआ। कोई पूरा परिणाम उपलब्ध नहीं है; कृपया दोबारा प्रयास करें।";
}
