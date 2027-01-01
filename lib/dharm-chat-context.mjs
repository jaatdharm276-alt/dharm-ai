const MAX_CONTEXT_MESSAGE_CHARS = 6000;
const MAX_CONTEXT_MESSAGES = 12;

const INTERNAL_ARTIFACT_MARKERS = [
  /system prompt/i,
  /frontend code/i,
  /पूरा कोड/i,
  /बदली हुई फ़ाइलों का पूरा कोड/i,
  /फ़ाइल\s*\d+\s*:/i,
  /file path/i,
  /copy.?paste/i,
];

function isCodeHeavy(content) {
  const text = String(content || "");
  const fencedBlocks = (text.match(/```/g) || []).length / 2;
  const codeSignals = (text.match(/^\s*(?:import |export |const |let |function |class |return |\/\*|\*\/|\.\w+\s*\{|<\w+[\s/>])/gm) || []).length;
  const lines = text.split(/\r?\n/).length;
  return fencedBlocks >= 1 || (lines >= 8 && codeSignals >= 4);
}

export function isDharmContextMessageUseful(message) {
  if (!message || (message.role !== "user" && message.role !== "assistant")) return false;
  const content = String(message.content || "").trim();
  if (!content) return false;
  if (message.role === "assistant") {
    if (content.length > MAX_CONTEXT_MESSAGE_CHARS || isCodeHeavy(content)) return false;
    if (INTERNAL_ARTIFACT_MARKERS.some((pattern) => pattern.test(content))) return false;
  }
  return true;
}

export function filterDharmConversationHistory(messages) {
  if (!Array.isArray(messages)) return [];
  return messages
    .filter(isDharmContextMessageUseful)
    .slice(-MAX_CONTEXT_MESSAGES)
    .map(({ role, content }) => ({
      role,
      content: String(content).trim().slice(0, MAX_CONTEXT_MESSAGE_CHARS),
    }));
}
