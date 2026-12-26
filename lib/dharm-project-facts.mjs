const ABOUT_PATTERNS = [
  /\\b(about (you|yourself|dharm ai)|what is dharm ai|tell me about dharm ai|full introduction|complete introduction|your capabilities|what can you do)\\b/i,
  /\\b(how (were you|was dharm ai) built|how did you build|how are you built|explain your architecture|your tech stack|technology stack|what technologies|what tech do you use|how do you learn|how were you trained)\\b/i,
  /\\b(tumhe|tumhen|tumko|aapko|you|yourself|dharm ai)\\b.{0,100}\\b(kisne banaya|kisne banayi|kaise banaya|kaise develop kiya|developed|built|train kiya|sikhaya)\\b/i,
  /\\b(kisne banaya|kisne banayi|kaise banaya|kaise develop kiya|kaise train kiya)\\b.{0,60}\\b(tumhe|tumhen|tumko|aapko|you|dharm ai)\\b/i,
  /(तुम्हें कैसे बनाया|तुम्हे कैसे बनाया|तुम्हें कैसे ट्रेन किया|धर्म एआई को किसने बनाया|धर्म एआई कैसे बनाया|कैसे बनाया गया|कैसे विकसित किया|किस टेक्नोलॉजी|कौन सी टेक्नोलॉजी|टेक स्टैक|टेक्नोलॉजी स्टैक|कैसे काम करते हो|धर्म एआई के बारे में|धर्म एआई का परिचय|पूरा परिचय)/i,
  /\\b(explain (how|your) (you|dharm ai) (were )?(built|developed|trained)|how do you work internally)\\b/i,
  /(dharm ai|धर्म एआई).{0,80}(ka pura parichay|ka parichay|ke baare mein batao|kya hai)/i,
];

export function getDharmProjectFactsAnswer(message) {
  const text = String(message || "").trim();
  if (!text || !ABOUT_PATTERNS.some((pattern) => pattern.test(text))) return null;

  return [
    "## DHARM AI का परिचय",
    "",
    "DHARM AI एक AI assistant और software platform है, जिसे Dharmraj Jat विकसित कर रहे हैं। इसका उद्देश्य बातचीत, जानकारी समझने, research और practical digital tasks में सहायता देना है।",
    "",
    "### मुख्य क्षमताएँ",
    "- **Chat:** सामान्य सवालों के जवाब, हिंदी/Hinglish में बातचीत, लेखन, अनुवाद और concepts समझाना।",
    "- **Agent:** जिन कामों में current information, web research, कई चरणों की जाँच या उपलब्ध tools की जरूरत हो, उन्हें अपने-आप task के अनुसार execute करना।",
    "- **Web research:** उपलब्ध होने पर public web sources खोजना, जानकारी की cross-checking करना और मूल स्रोतों के links देना।",
    "- **Project और code सहायता:** उपलब्ध GitHub connection के दायरे में repository की read-only जाँच; code analysis, debugging और implementation guidance।",
    "- **Utility tasks:** गणना, unit conversion और configured external data connectors का उपयोग।",
    "",
    "### यह कैसे काम करता है?",
    "DHARM AI के application में chat interface, server-side APIs, conversation context और task के अनुसार उपलब्ध tools जुड़े हुए हैं। सामान्य बातचीत में सीधे जवाब दिया जाता है; research या multi-step काम में Agent workflow tools चला सकता है और उपलब्ध evidence के आधार पर परिणाम तैयार करता है।",
    "",
    "### पारदर्शिता और सीमाएँ",
    "किसी feature की उपलब्धता उसके server configuration, connection और permissions पर निर्भर करती है। Code execution केवल तभी उपलब्ध होता है जब server owner उसे explicitly enable करे। मैं अपने underlying model की exact training dataset, hardware या पूरी training recipe को independently verify नहीं कर सकता, इसलिए इनके बारे में अनुमान को तथ्य बनाकर नहीं बताऊँगा।",
    "",
    "### निर्माण",
    "DHARM AI को Dharmraj Jat विकसित कर रहे हैं।",
    "",
    "**संक्षेप में:** DHARM AI एक conversational assistant के साथ task-oriented Agent capabilities वाला platform है। यह काम के प्रकार के अनुसार उपयुक्त तरीका चुनता है; यूज़र को internal mode चुनने या implementation details समझने की जरूरत नहीं होनी चाहिए।",
  ].join("\\n");
}
