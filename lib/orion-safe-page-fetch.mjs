/**
 * Safe interim page-enrichment policy.
 *
 * Search-result URLs are untrusted input. Node fetch with manual redirect
 * checks is not sufficient to prevent DNS rebinding because hostname
 * validation and socket connection are separate operations. Until the app
 * has an egress proxy that validates and pins resolved IPv4/IPv6 addresses
 * for every connection and redirect, do not fetch result URLs server-side.
 * Provider-returned snippets remain usable and are still relevance-filtered.
 */
export async function enrichSearchResultsWithPageContent(results, signal) {
  if (signal?.aborted) {
    const error = new Error("The operation was aborted.");
    error.name = "AbortError";
    throw error;
  }
  return (Array.isArray(results) ? results : []).slice(0, 3);
}
