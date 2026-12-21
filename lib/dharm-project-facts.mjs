const ABOUT_PATTERNS = [
  /\b(how (were you|was dharm ai) built|how did you build|how are you built|explain your architecture|your tech stack|technology stack|what technologies|what tech do you use)\b/i,
  /\b(tumhe|tumhen|tumko|aapko|you|yourself|dharm ai)\b.{0,100}\b(kisne banaya|kisne banayi|kaise banaya|kaise develop kiya|developed|built)\b/i,
  /\b(kisne banaya|kisne banayi|kaise banaya|kaise develop kiya)\b.{0,60}\b(tumhe|tumhen|tumko|aapko|you|dharm ai)\b/i,
  /(तुम्हें कैसे बनाया|तुम्हे कैसे बनाया|धर्म एआई को किसने बनाया|धर्म एआई कैसे बनाया|कैसे बनाया गया|कैसे विकसित किया|किस टेक्नोलॉजी|कौन सी टेक्नोलॉजी|टेक स्टैक|टेक्नोलॉजी स्टैक|कैसे काम करते हो)/i,
  /\b(explain (how|your) (you|dharm ai) (were )?(built|developed)|how do you work internally)\b/i,
];

export function getDharmProjectFactsAnswer(message) {
  const text = String(message || "").trim();
  if (!text || !ABOUT_PATTERNS.some((pattern) => pattern.test(text))) return null;

  return [
    "## DHARM AI कैसे बनाया गया है?",
    "",
    "DHARM AI को **Dharmraj Jat** ने बनाया और विकसित किया है। यह एक AI application/platform है—इसे शून्य से अपना foundational LLM train करके नहीं बनाया गया है। यह configured external language-model API का उपयोग करता है।",
    "",
    "| Layer | Verified implementation |",
    "|---|---|",
    "| Web application | Next.js 16 और React 19 |",
    "| Server/API | Next.js Route Handlers, Node.js 22–24 |",
    "| AI responses | Groq API के जरिए LLM inference; Gemini fallback केवल deployment में explicitly enabled होने पर |",
    "| Agent workflow | Tool-calling, bounded specialist agents, evidence checks और streaming responses |",
    "| Agent tools | Public web search, connected होने पर read-only GitHub inspection, India date/time, calculations, unit conversion और allowlisted Open-Meteo API |",
    "| Hosting/deployment | Vercel |",
    "| Rate limiting | Upstash Redis integration, deployment configuration पर निर्भर |",
    "",
    "## क्या-क्या अभी verified नहीं है?",
    "इस project के उपलब्ध code और configuration से PyTorch/DeepSpeed/LoRA model training, Hugging Face training pipeline, FastAPI/Uvicorn, LangChain, Docker/Kubernetes या AWS/GCP infrastructure का उपयोग प्रमाणित नहीं होता। इसलिए मैं इन्हें DHARM AI की technology stack बताकर दावा नहीं करूँगा।",
    "",
    "## आसान भाषा में",
    "Dharmraj Jat ने DHARM AI का application, backend, Chat और Agent workflows बनाए हैं। जवाब देने वाला language model API के जरिए चलता है; DHARM AI की अपनी पहचान, routing, tools, security rules और application logic इसके ऊपर काम करते हैं।",
    "",
    "यह जानकारी repository और उपलब्ध deployment configuration के आधार पर है। किसी component की live deployment स्थिति अलग से verify किए बिना उसे production में active नहीं बताना चाहिए।",
  ].join("\n");
}
