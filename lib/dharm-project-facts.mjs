const ABOUT_PATTERNS = [
  /\b(how (were you|was dharm ai) built|how did you build|how are you built|explain your architecture|your tech stack|technology stack|what technologies|what tech do you use|how do you learn|how were you trained)\b/i,
  /\b(tumhe|tumhen|tumko|aapko|you|yourself|dharm ai)\b.{0,100}\b(kisne banaya|kisne banayi|kaise banaya|kaise develop kiya|developed|built|train kiya|sikhaya)\b/i,
  /\b(kisne banaya|kisne banayi|kaise banaya|kaise develop kiya|kaise train kiya)\b.{0,60}\b(tumhe|tumhen|tumko|aapko|you|dharm ai)\b/i,
  /(तुम्हें कैसे बनाया|तुम्हे कैसे बनाया|तुम्हें कैसे ट्रेन किया|धर्म एआई को किसने बनाया|धर्म एआई कैसे बनाया|कैसे बनाया गया|कैसे विकसित किया|किस टेक्नोलॉजी|कौन सी टेक्नोलॉजी|टेक स्टैक|टेक्नोलॉजी स्टैक|कैसे काम करते हो)/i,
  /\b(explain (how|your) (you|dharm ai) (were )?(built|developed|trained)|how do you work internally)\b/i,
];

export function getDharmProjectFactsAnswer(message) {
  const text = String(message || "").trim();
  if (!text || !ABOUT_PATTERNS.some((pattern) => pattern.test(text))) return null;

  return [
    "## मुझे (DHARM AI) कैसे बनाया गया?",
    "",
    "मुझे समझने का सबसे अच्छा तरीका यह है कि ChatGPT जैसे modern AI assistants की development प्रक्रिया समझी जाए। ऐसे systems आम तौर पर कई चरणों में बनाए जाते हैं:",
    "",
    "### 1. डेटा तैयार करना",
    "किताबों, लेखों, code और अन्य वैध रूप से उपलब्ध या licensed text sources जैसे बड़े datasets इकट्ठा किए जाते हैं। फिर duplicate, spam, खराब formatting और low-quality सामग्री को filter किया जाता है। Privacy और copyright से जुड़े नियम भी लागू किए जाते हैं।",
    "",
    "### 2. Tokenization और Transformer model",
    "Text को छोटे units यानी tokens में बदला जाता है। फिर Transformer neural network को train किया जाता है। इसका attention mechanism context में अलग-अलग शब्दों और tokens के संबंध समझने में मदद करता है।",
    "",
    "### 3. Pre-training",
    "Model को बहुत बड़े text corpus पर अगला token predict करना सिखाया जाता है। अरबों training examples से यह भाषा के patterns, facts के संबंध, code और reasoning के कुछ उपयोगी patterns सीखता है। यह चरण model की बुनियादी क्षमता तैयार करता है।",
    "",
    "### 4. Supervised fine-tuning",
    "इसके बाद इंसानों द्वारा लिखे या जाँचे गए अच्छे instruction-answer और conversation examples से model को user के सवाल समझने, निर्देश मानने और उपयोगी जवाब देने के लिए fine-tune किया जाता है।",
    "",
    "### 5. Human feedback और preference training",
    "एक ही सवाल के कई संभावित जवाबों की गुणवत्ता पर human reviewers feedback देते हैं। इन preferences से reward model बनाया जा सकता है और RLHF जैसी techniques से model के responses को अधिक helpful और instruction-following बनाया जाता है। हर modern model में एक जैसी training recipe इस्तेमाल हो, यह जरूरी नहीं है।",
    "",
    "### 6. Safety और reliability",
    "Model को harmful requests, privacy, bias, गलत जानकारी और prompt attacks के लिए test किया जाता है। Red-teaming, safety tuning, policy checks और refusal behavior से जोखिम कम किए जाते हैं—हालाँकि कोई model पूरी तरह गलती-मुक्त नहीं होता।",
    "",
    "### 7. Evaluation और लगातार सुधार",
    "Math, coding, language, factuality, reasoning और real-world tasks पर benchmark तथा human evaluation की जाती है। कमजोरियों को पहचानकर data, training और system behavior में सुधार किया जाता है।",
    "",
    "### 8. ChatGPT जैसा product बनाना",
    "Trained model को बड़े-scale inference infrastructure पर serve किया जाता है। उसके आसपास API/backend, conversation context, memory controls, tools, web search, monitoring, security layers और chat interface बनाए जाते हैं। Tool use और web search model की मूल training से अलग product capabilities भी हो सकती हैं।",
    "",
    "## यह प्रक्रिया मेरे बारे में कैसे लागू होती है?",
    "मैं DHARM AI हूँ। मेरे जवाब एक पहले से trained language model की सेवा और DHARM AI के application instructions तथा उपलब्ध tools के संयोजन से बनते हैं। ChatGPT के सार्वजनिक research से ऊपर बताई गई modern AI development प्रक्रिया समझी जा सकती है; लेकिन इसका अर्थ यह नहीं कि मेरा underlying model ChatGPT है या मुझे OpenAI ने train किया है। मेरे exact underlying model की private training dataset, hardware और पूरी training recipe मेरे पास उपलब्ध नहीं है, इसलिए मैं उनके बारे में अनुमान लगाकर दावा नहीं करता।",
    "",
    "संक्षेप में: पहले बड़े data से language model की क्षमता विकसित की जाती है, फिर human examples और feedback से उसे उपयोगी व सुरक्षित बनाया जाता है, और अंत में उसे tools तथा application के साथ जोड़कर AI assistant का रूप दिया जाता है।",
  ].join("\n");
}
