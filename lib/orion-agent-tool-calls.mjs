/**
 * Normalize provider tool-call envelopes before adding them to the conversation.
 * Tool-call IDs are used as foreign keys by chat-completion APIs: missing or
 * duplicate IDs can make an otherwise recoverable tool round fail entirely.
 */
export function normalizeProviderToolCalls(rawCalls) {
  if (!Array.isArray(rawCalls)) return [];

  const usedIds = new Set();
  return rawCalls.map((call, index) => {
    const suppliedId = typeof call?.id === "string" ? call.id.trim().slice(0, 128) : "";
    let id = suppliedId && !usedIds.has(suppliedId) ? suppliedId : `orion_tool_call_${index + 1}`;
    let suffix = 1;
    while (usedIds.has(id)) {
      id = `orion_tool_call_${index + 1}_${suffix}`;
      suffix += 1;
    }
    usedIds.add(id);

    const suppliedName = typeof call?.function?.name === "string"
      ? call.function.name.trim().slice(0, 128)
      : "";
    const name = suppliedName || "unknown_tool";

    const rawArguments = call?.function?.arguments;
    const argumentsText = typeof rawArguments === "string" && rawArguments.length <= 16_000
      ? rawArguments
      : '{"__invalid_provider_arguments__":true}';

    return {
      id,
      type: "function",
      function: { name, arguments: argumentsText },
    };
  });
}
