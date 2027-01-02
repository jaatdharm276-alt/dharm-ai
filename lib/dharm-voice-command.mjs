const HIGH_IMPACT_PATTERNS = [
  /\b(delete|remove|erase|transfer|send money|pay|purchase|buy|sell|submit|publish|change password|reset password|close account)\b/i,
  /(हटा(ओ|ना)?|मिटा(ओ|ना)?|पैसे भेज|पैसा ट्रांसफर|भुगतान कर|खरीद(ो|ना)?|बेच(ो|ना)?|सबमिट कर|पब्लिश कर|पासवर्ड बदल|अकाउंट बंद)/u,
];

const RESEARCH_PATTERNS = [
  /\b(search|research|look up|find sources|latest|current|today|compare)\b/i,
  /(खोजो|सर्च करो|रिसर्च करो|ताज़ा जानकारी|आज की जानकारी|अभी की जानकारी|तुलना करो|स्रोत ढूँढो)/u,
];

const WORKSPACE_PATTERNS = [
  /\b(upload|download|open|delete|rename|move|save|create|convert|export|import)\b.{0,60}\b(file|document|pdf|spreadsheet|excel)\b/i,
  /\b(file|document|pdf|spreadsheet|excel)\b.{0,60}\b(upload|download|open|delete|rename|move|save|create|convert|export|import)\b/i,
  /\b(file|document|pdf|spreadsheet|excel)\b.{0,60}(अपलोड|डाउनलोड|खोल|हट|मिटा|बदल|सेव|बन|कन्वर्ट|निर्यात)/iu,
  /(अपलोड|डाउनलोड|खोल|हट|मिटा|बदल|सेव|बन|कन्वर्ट|निर्यात).{0,60}\b(file|document|pdf|spreadsheet|excel)\b/iu,
  /(फाइल|दस्तावेज़|पीडीएफ|स्प्रेडशीट|एक्सेल).{0,60}(अपलोड|डाउनलोड|खोल|हट|मिटा|बदल|सेव|बन|कन्वर्ट|निर्यात)/u,
  /(अपलोड|डाउनलोड|खोल|हट|मिटा|बदल|सेव|बन|कन्वर्ट|निर्यात).{0,60}(फाइल|दस्तावेज़|पीडीएफ|स्प्रेडशीट|एक्सेल)/u,
];

const AGENT_PATTERNS = [
  /\b(build|implement|debug|fix|analy[sz]e|create|prepare|complete|run tests|deploy)\b/i,
  /(बनाओ|लागू करो|इम्प्लीमेंट करो|ठीक करो|जाँच करो|विश्लेषण करो|पूरा करो|टेस्ट चलाओ|तैयार करो)/u,
];

function normalizeTranscript(value) {
  if (typeof value !== "string") return "";
  return value
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 4000);
}

/**
 * Classifies a transcript only; it never executes a command or grants a tool.
 * High-impact language is always gated for explicit visual confirmation.
 */
export function classifyDharmVoiceCommand(transcript) {
  const text = normalizeTranscript(transcript);
  if (!text) {
    return { intent: "unclear", confidence: 0, requiresConfirmation: false, transcript: "" };
  }

  if (HIGH_IMPACT_PATTERNS.some((pattern) => pattern.test(text))) {
    return { intent: "high_impact", confidence: 1, requiresConfirmation: true, transcript: text };
  }

  if (RESEARCH_PATTERNS.some((pattern) => pattern.test(text))) {
    return { intent: "research", confidence: 0.9, requiresConfirmation: false, transcript: text };
  }

  if (WORKSPACE_PATTERNS.some((pattern) => pattern.test(text))) {
    return { intent: "workspace", confidence: 0.85, requiresConfirmation: false, transcript: text };
  }

  if (AGENT_PATTERNS.some((pattern) => pattern.test(text))) {
    return { intent: "agent_task", confidence: 0.85, requiresConfirmation: false, transcript: text };
  }

  if (text.length >= 2) {
    return { intent: "conversation", confidence: 0.65, requiresConfirmation: false, transcript: text };
  }

  return { intent: "unclear", confidence: 0.2, requiresConfirmation: false, transcript: text };
}

/**
 * Maps a recognized voice command to an existing governed product boundary.
 * This returns routing intent only; it never invokes a tool or executes work.
 */
export function routeDharmVoiceCommand(transcript) {
  const classification = classifyDharmVoiceCommand(transcript);
  if (classification.intent === "high_impact") {
    return { ...classification, route: "confirmation", requiresVisualConfirmation: true };
  }
  if (classification.intent === "unclear" || classification.confidence < 0.6) {
    return { ...classification, route: "clarify", requiresVisualConfirmation: false };
  }
  if (classification.intent === "research" || classification.intent === "agent_task") {
    return { ...classification, route: "agent", requiresVisualConfirmation: false };
  }
  if (classification.intent === "workspace") {
    return { ...classification, route: "workspace", requiresVisualConfirmation: false };
  }
  return { ...classification, route: "chat", requiresVisualConfirmation: false };
}
