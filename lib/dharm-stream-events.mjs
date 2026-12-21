/** Return only user-facing assistant text from an OpenAI-compatible SSE event. */
export function getDharmAssistantDelta(event) {
  const content = event?.choices?.[0]?.delta?.content;
  return typeof content === "string" ? content : "";
}
