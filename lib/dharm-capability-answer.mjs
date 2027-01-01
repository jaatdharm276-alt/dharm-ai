import { getDharmCapabilityRegistry } from "./dharm-capabilities.mjs";

const CAPABILITY_QUESTION = /(?:\bwhat can you do\b|\bwhat are your capabilities\b|\bavailable capabilities\b|\bwhat features do you have\b|\bwhat can dharm ai do\b|\bwhat can i ask\b|\bcapabilities\b|क्या कर सकते हो|क्या कर सकती हो|क्या-क्या कर सकते|कौन-सी सुविधाएँ|कौन सी सुविधाएं|उपलब्ध क्षमताएँ|उपलब्ध क्षमताएं|तुम्हारी क्षमता|तुम्हारी सुविधाएँ|तुम्हारी सुविधाएं|क्या-क्या सुविधा|क्या कर सकता है|क्या कर सकती है|क्या कर पाता है|क्या कर पाती है)/iu;

function isEnabled(status) {
  return status === "configured" || status === "enabled" || status === "enabled_with_provider_fallback";
}

export function getDharmCapabilitiesAnswer(message) {
  if (!CAPABILITY_QUESTION.test(String(message || "").normalize("NFKC"))) return null;

  const registry = getDharmCapabilityRegistry();
  const lines = [
    "## DHARM AI की वास्तविक उपलब्ध क्षमताएँ",
    "",
    "आपको अलग-अलग मोड चुनने की ज़रूरत नहीं है। काम के अनुसार सिस्टम अपने-आप उपयुक्त क्षमता चुनता है।",
    "",
    "### अभी उपलब्ध",
    "- **सामान्य बातचीत और लेखन:** सवाल-जवाब, समझाना, योजना, ड्राफ्ट और विचार।",
    "- **टेक्स्ट विश्लेषण:** दिए गए टेक्स्ट का सारांश, मुख्य बिंदु और भाषा-आधारित विश्लेषण।",
    "- **गणना और यूनिट कन्वर्ज़न:** सुरक्षित अंकगणित और समर्थित इकाइयों का रूपांतरण।",
  ];

  if (isEnabled(registry.web_research.status)) {
    lines.push("- **लाइव वेब रिसर्च:** सार्वजनिक वेब पर read-only खोज; उपलब्ध परिणामों के स्रोत/लिंक उत्तर में दिए जाते हैं। खोज सेवा असफल या बंद होने पर लाइव पुष्टि का दावा नहीं किया जाएगा।");
  } else {
    lines.push("- **लाइव वेब रिसर्च:** इस समय बंद है; इसलिए ताज़ा जानकारी की पुष्टि उपलब्ध नहीं है।");
  }

  lines.push("- **GitHub निरीक्षण:** कनेक्टेड GitHub installation और अनुमत repository उपलब्ध होने पर read-only फ़ाइल/कोड निरीक्षण; repository में बदलाव नहीं।");
  lines.push("- **बाहरी डेटा कनेक्टर:** allowlisted read-only GET अनुरोध; अभी मौसम और स्थान खोज के built-in connectors उपलब्ध हैं।");

  if (registry.code_workspace.status === "enabled") {
    lines.push("- **कोड चलाना:** Python और JavaScript के लिए सीमित remote sandbox उपलब्ध है; केवल स्पष्ट अनुरोध पर और संवेदनशील कोड/सीक्रेट के बिना।");
  } else {
    lines.push("- **कोड चलाना:** अभी बंद है। कोड लिखना/समझाना संभव है, लेकिन इस समय उसे यहाँ execute करने का दावा नहीं किया जाएगा।");
  }

  lines.push(
    "",
    "### अभी उपलब्ध नहीं",
    "- मनमाने shell/terminal commands या server/file-system में सीधे बदलाव।",
    "- बिना अनुमति किसी भी वेबसाइट पर login, click, form submit या browser को अपने-आप नियंत्रित करना।",
    "- अनियंत्रित API calls, private account access या secrets तक पहुँच।",
    "",
    "**सटीकता का नियम:** कोई live search, repository read या external action तभी सफल बताया जाएगा जब संबंधित tool वास्तव में चला हो और उसका परिणाम मिला हो।"
  );

  return lines.join("\n");
}
