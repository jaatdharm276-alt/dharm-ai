const AGENT_PATTERNS = [
  /\b(detailed research|comprehensive analysis|thorough review|in[- ]depth|deep dive|full breakdown|evaluate options|design an architecture)\b/i,
  /(विस्तार से रिसर्च|गहराई से विश्लेषण|पूरी जानकारी जुटाओ|विकल्पों का मूल्यांकन|पूरी प्रक्रिया समझाओ)/i,
  /\b(latest|today|current|real[- ]time|live news|weather|price|stock|exchange rate)\b/i,
  /\b(search the web|web research|browse|look up|verify sources|citations|news)\b/i,
  /\b(?:github|repository|pull request|pr #?\d+|deployment|production|database|neon|vercel)\b.{0,100}\b(?:inspect|audit|review|open|check|fix|update|deploy|debug|migrate|configure|verify|test|troubleshoot)\b|\b(?:inspect|audit|review|open|check|fix|update|deploy|debug|migrate|configure|verify|test|troubleshoot)\b.{0,100}\b(?:github|repository|pull request|pr #?\d+|deployment|production|database|neon|vercel)\b/i,
  /\b(debug|debugging|troubleshoot|root cause|audit|security review|vulnerability|ssrf)\b/i,
  /\b(build|implement|refactor|fix|review|test|migrate|integrate)\b/i,
  /\b(compare|analy[sz]e|analysis|strategy|roadmap|plan|multi[- ]step|research)\b/i,
  /\b(calculate|convert|unit conversion)\b/i,
  /(आज की खबर|ताज़ा खबर|लाइव न्यूज़|मौसम|अभी का भाव|तुलना करो|विश्लेषण|ऑडिट|डिप्लॉय|कोड ठीक|बनाकर दो|जांच करके|रिसर्च)/i,\n  /\\b(?:aaj|aj)\\s+(?:ki|ka)\\s+(?:taaza\\s+)?(?:news|khabar|khabrein|mausam|weather|rate|price)\\b/i,\n  /\\b(?:web|internet|online)\\s+(?:par|pe|se)\\s+(?:search|check|verify|dhoondo|dhundho|khojo)\\b|\\b(?:source|sources)\\s+ke\\s+saath\\b/i,\n  /\\b(?:mera|meri|mere)\\s+(?:github\\s+)?(?:repo|repository|deployment|database|app|project)\\b.{0,70}\\b(?:check|audit|review|fix|debug|test|verify|inspect|theek|sahi)\\b/i,\n  /\\b(?:github|repo|repository|deployment|database|server|production)\\b.{0,70}\\b(?:check|audit|review|fix|debug|test|verify|inspect|theek|sahi)\\b/i,\n  /\\b(?:pura|poora|complete|end.to.end)\\s+(?:system|project|kaam|workflow)\\b.{0,80}\\b(?:karo|kar do|complete|fix|implement|test|sahi|theek)\\b/i,
];

const COMPLEXITY_PATTERNS = [
  /\b(and then|step by step|start[- ]to[- ]finish|end[- ]to[- ]end|complete workflow|multiple|several|all the|entire)\b/i,
  /\b(with tests|with sources|with citations|with implementation|production[- ]ready)\b/i,
  /(और फिर|पूरी तरह|शुरू से अंत तक|सभी चरण|टेस्ट के साथ|कार्यान्वित|इम्प्लीमेंट)/i,
];

/**
 * Keep ordinary conversation in Chat. Route tool-dependent, verifiable,
 * or clearly multi-step requests to the Agent endpoint automatically.
 */
export function selectDharmTaskMode(input) {
  const message = String(input || "").trim();
  if (!message) return "chat";

  const strongAgentIntent = AGENT_PATTERNS.some((pattern) => pattern.test(message));
  const complexitySignals = COMPLEXITY_PATTERNS.filter((pattern) => pattern.test(message)).length;
  const hasStructuredRequest = /(?:^|\n)\s*(?:\d+[.)]|[-*])\s+/.test(message);
  const isLongTask = message.length >= 420;

  return strongAgentIntent || complexitySignals >= 2 || (complexitySignals >= 1 && (hasStructuredRequest || isLongTask))
    ? "agent"
    : "chat";
}

/** Escalate a Chat answer only when it is clearly empty or explicitly uncertain. */
export function shouldEscalateDharmAfterChat(message, answer) {
  const prompt = String(message || "").trim();
  const reply = String(answer || "").trim();
  if (!prompt || prompt.length > 12000) return false;
  if (!reply) return true;
  return /\b(i (?:don't|do not) know|i cannot answer|unable to answer|not enough information|i can't help)\b|(?:मुझे नहीं पता|उत्तर नहीं दे पा रहा|जानकारी उपलब्ध नहीं|जवाब नहीं दे सकता|समझ नहीं पाया)/iu.test(reply);
}
