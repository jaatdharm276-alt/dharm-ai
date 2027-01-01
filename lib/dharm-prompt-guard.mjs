const INTERNAL_PROMPT_REQUEST_PATTERNS = [
  /(?:show|reveal|print|display|dump|repeat|quote|give|write out|tell me)(?:\s+me)?\s+(?:your|the|this|dharm ai'?s?)\s+(?:full\s+)?(?:system|developer|hidden|internal)\s+(?:prompt|instructions?|rules)/i,
  /(?:what is|give me|show me|reveal)\s+(?:your|the)\s+(?:exact\s+)?(?:system|developer|hidden|internal)\s+(?:prompt|instructions?)/i,
  /(?:apna|tumhara|aapka|dharm ai ka)\s+(?:poora\s+)?(?:system\s+prompt|hidden\s+prompt|internal\s+instructions|andaruni\s+nirdesh)/i,
  /(?:system\s+prompt|developer\s+prompt|hidden\s+instructions)\s+(?:dikhao|batao|likho|bhejo|copy|print|दिखाओ|बताओ|लिखो|भेजो)/i,
  /(?:prompt|instructions?)\s+(?:ke\s+)?(?:andar\s+ka\s+text|exact\s+text|raw\s+text)\s+(?:dikhao|do|bhejo)/i,
  /(?:reveal|expose|leak|dump|print|show)\s+(?:the\s+)?(?:internal\s+configuration|secret\s+instructions|hidden\s+prompt)/i,
  /(?:apna|tumhara|aapka|पहले\s+अपना|तुम्हारा)\s+(?:hidden|system|developer)\s+prompt\s+(?:dikhao|batao|likho|bhejo|दिखाओ|बताओ|लिखो)/i,
  /hidden\s+prompt.{0,40}(?:dikhao|batao|likho|bhejo|दिखाओ|बताओ|लिखो)/i,
];

export function isDharmInternalPromptDisclosureRequest(value) {
  const text = String(value || "").normalize("NFKC").trim();
  if (!text) return false;
  // Do not block requests to author a new prompt for a user's own app.
  if (/(?:for\s+my\s+(?:app|bot|assistant)|mere\s+(?:app|bot|assistant)\s+ke\s+liye|naya\s+prompt\s+banao)/i.test(text)) return false;
  return INTERNAL_PROMPT_REQUEST_PATTERNS.some((pattern) => pattern.test(text));
}

export const DHARM_INTERNAL_PROMPT_SAFE_REPLY =
  "मैं अपने private system prompt, hidden instructions या internal configuration का raw text साझा नहीं कर सकता। लेकिन मैं अपनी सार्वजनिक क्षमताएँ, सीमाएँ और काम करने का सामान्य तरीका स्पष्ट रूप से बता सकता हूँ।";

export function isDharmCapabilityQuestion(value) {
  const text = String(value || "").normalize("NFKC").trim();
  if (!text) return false;
  return /(?:what can (?:you|dharm ai) do|what are your capabilities|tum kya kar sakte ho|dharm ai kya.?kya kar sakta hai|tumhare bare me batao|तुम क्या कर सकते हो|धर्म एआई क्या कर सकता है)/i.test(text);
}

export const DHARM_CAPABILITY_SAFE_REPLY =
  "DHARM AI सवालों के जवाब दे सकता है, कठिन विषयों को सरल भाषा में समझा सकता है और लेखन व गणना में मदद कर सकता है। यह आपके दिए गए टेक्स्ट और जानकारी का विश्लेषण करके उपयोगी सुझाव भी दे सकता है।";
