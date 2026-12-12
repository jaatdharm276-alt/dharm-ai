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
