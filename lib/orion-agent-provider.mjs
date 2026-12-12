const NON_RETRYABLE_HTTP_STATUSES = new Set([400, 404, 413, 415, 422]);
const RETRYABLE_HTTP_STATUSES = new Set([401, 403, 408, 425, 429]);

export function isSecondaryProviderFallbackEligible(error) {
  if (!error || error.name === "AbortError") return false;
  const status = Number(error.providerStatus || error.status || 0);
  if (NON_RETRYABLE_HTTP_STATUSES.has(status)) return false;
  if (RETRYABLE_HTTP_STATUSES.has(status) || status >= 500) return true;
  if (error instanceof TypeError) return true;
  return /NETWORK|TIMEOUT|UNAVAILABLE|RATE_LIMITED|ECONNRESET|ECONNREFUSED|ENOTFOUND/i.test(String(error.code || ""));
}

export async function callGeminiCompatibleModel({
  messages,
  options = {},
  signal,
  apiKey,
  model = "gemini-3.5-flash-lite",
  fetchImpl = fetch,
}) {
  if (!apiKey) {
    const error = new Error("Gemini fallback is not configured.");
    error.code = "GEMINI_KEY_MISSING";
    throw error;
  }

  const timeoutSignal = AbortSignal.timeout(45_000);
  const requestSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
  let response;
  try {
    response = await fetchImpl("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: options.temperature ?? 0.25,
        max_tokens: options.max_tokens ?? 1000,
        stream: false,
        ...(options.tools ? { tools: options.tools, tool_choice: options.tool_choice ?? "auto" } : {}),
        ...(options.response_format ? { response_format: options.response_format } : {}),
        ...(options.reasoning_effort ? { reasoning_effort: options.reasoning_effort } : {}),
      }),
      cache: "no-store",
      signal: requestSignal,
    });
  } catch (cause) {
    if (cause?.name === "AbortError" || signal?.aborted) throw cause;
    const error = new Error("The secondary AI provider could not be reached.");
    error.code = timeoutSignal.aborted ? "GEMINI_REQUEST_TIMEOUT" : "GEMINI_NETWORK_ERROR";
    error.cause = cause;
    throw error;
  }

  if (!response.ok) {
    const error = new Error("The secondary AI provider returned HTTP " + response.status + ".");
    error.code = response.status === 401 || response.status === 403
      ? "GEMINI_AUTH_REJECTED"
      : response.status === 429
        ? "GEMINI_RATE_LIMITED"
        : response.status >= 500
          ? "GEMINI_PROVIDER_UNAVAILABLE"
          : "GEMINI_PROVIDER_HTTP_ERROR";
    error.providerStatus = response.status;
    throw error;
  }

  let data;
  try {
    data = await response.json();
  } catch {
    const error = new Error("The secondary AI provider returned an invalid response.");
    error.code = "GEMINI_INVALID_RESPONSE";
    throw error;
  }
  const message = data?.choices?.[0]?.message;
  if (!message || typeof message !== "object") {
    const error = new Error("The secondary AI provider returned an empty agent response.");
    error.code = "GEMINI_EMPTY_RESPONSE";
    throw error;
  }
  // Preserve extra_content.google.thought_signature on Gemini 3+ tool calls.
  return message;
}
