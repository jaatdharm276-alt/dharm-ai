const EXTERNAL_EVIDENCE_PATTERN = /\b(latest|today|budget|price|cost|box office|collection|official|statistics|live|recent)\b|\bcurrent\s+(?:price|cost|rate|status|version|weather|score|news|updates?|statistics|data)\b|(?:बजट|कीमत|मूल्य|ताज़ा|ताजा|आज की खबर|वर्तमान|आधिकारिक|आँकड़े|आंकड़े|संग्रह)/iu;

export function needsExternalEvidenceForMessage(message) {
  return EXTERNAL_EVIDENCE_PATTERN.test(String(message ?? ""));
}
