/**
 * Cloudflare Browser Run provider adapter.
 *
 * Deliberately not exposed through a public route until authenticated tenant
 * identity and a durable owner-approved atomic spend ledger are connected.
 * Every failure is closed and every acquired session is explicitly destroyed.
 */
import { isIP } from "node:net";

const API_BASE = "https://api.cloudflare.com/client/v4/accounts";

function normalizePublicHttpsUrl(value) {
  let url;
  try { url = new URL(String(value || "")); } catch { throw new TypeError("A valid public HTTPS URL is required."); }
  // A terminal DNS dot is equivalent to the same hostname without the dot.
  // Normalize it before local-name and IP checks so localhost. and 127.0.0.1.
  // cannot bypass the deny rules.
  const host = url.hostname.toLowerCase().replace(/^\\[|\\]$/g, "").replace(/\\.$/, "");
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) {
    throw new TypeError("Only public HTTPS URLs on the default port are allowed.");
  }
  const reservedSuffixes = [
    ".localhost", ".local", ".internal", ".test", ".example", ".invalid",
    ".onion", ".arpa", ".home.arpa", ".lan", ".corp", ".intranet",
  ];
  if (!host || host === "localhost" || host.split(".").length < 2 ||
      reservedSuffixes.some((suffix) => host.endsWith(suffix)) ||
      host === "metadata.google" || host === "metadata.google.internal" ||
      isIP(host) !== 0 || host.includes(":")) {
    throw new TypeError("Private, literal-IP and reserved browser destinations are blocked.");
  }
  url.hostname = host;
  return { url: url.toString(), host };
}

async function readJsonResponse(response, label) {
  if (!response.ok) throw new Error(label + " failed (" + response.status + ").");
  const data = await response.json();
  if (!data || data.success !== true) throw new Error(label + " returned an unsuccessful result.");
  return data;
}

export async function runCloudflareBrowserRead({
  accountId, apiToken, url, tenantId, idempotencyKey, authorize,
  fetchImpl = fetch, timeoutMs = 20_000,
}) {
  if (typeof authorize !== "function") throw new Error("Cloud browser authorization gate is required.");
  if (typeof tenantId !== "string" || !tenantId || typeof idempotencyKey !== "string" || !idempotencyKey) {
    throw new Error("Authenticated tenant and idempotent task identity are required.");
  }
  const destination = normalizePublicHttpsUrl(url);
  if (!/^[a-f0-9]{32}$/.test(String(accountId || ""))) throw new Error("Cloud browser provider is not configured.");
  if (typeof apiToken !== "string" || apiToken.length < 20) throw new Error("Cloud browser provider is not configured.");

  // A grant is valid only when the atomic ledger reservation is already durable.
  const grant = await authorize({
    provider: "cloudflare-browser-run", operation: "read",
    tenantId, idempotencyKey, url: destination.url,
  });
  if (!grant || grant.allowed !== true ||
      typeof grant.approvalId !== "string" || !grant.approvalId ||
      typeof grant.reservationId !== "string" || !grant.reservationId ||
      !Number.isFinite(grant.maxBrowserMs) || grant.maxBrowserMs < 1000) {
    throw new Error("Cloud browser request denied: valid owner approval and atomic usage reservation are required.");
  }

  // Never let the caller/provider grant expand the adapter's own hard ceiling.
  const maxBrowserMs = Math.min(grant.maxBrowserMs, 15_000);
  const requestTimeoutMs = Math.min(Math.max(Number(timeoutMs) || 0, 1000), maxBrowserMs + 5000, 20_000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), requestTimeoutMs);
  const base = API_BASE + "/" + encodeURIComponent(accountId) + "/browser-run";
  const headers = { Authorization: "Bearer " + apiToken, "Content-Type": "application/json" };
  let sessionId = null;
  try {
    const acquiredResponse = await fetchImpl(base + "/devtools/browser?targets=true&keep_alive=" + maxBrowserMs, {
      method: "POST", headers,
      body: JSON.stringify({ guardrails: { allowedDomains: [destination.host] } }),
      signal: controller.signal, cache: "no-store",
    });
    const acquired = await readJsonResponse(acquiredResponse, "Cloud browser session acquisition");
    sessionId = String(acquired.sessionId || acquired.result?.sessionId || "");
    if (!/^[a-f0-9-]{20,64}$/i.test(sessionId)) throw new Error("Cloud browser did not return a valid session identifier.");

    const code = "async ({ page }) => { await page.goto(" + JSON.stringify(destination.url) +
      ", { waitUntil: 'domcontentloaded', timeout: " + Math.max(1000, maxBrowserMs - 1000) +
      " }); return { title: await page.title(), text: (await page.locator('body').innerText()).slice(0, 12000), url: page.url() }; }";
    const response = await fetchImpl(base + "/script/" + encodeURIComponent(sessionId), {
      method: "POST", headers,
      body: JSON.stringify({ code, library: "playwright", timeout: maxBrowserMs }),
      signal: controller.signal, cache: "no-store",
    });
    const data = await readJsonResponse(response, "Cloud browser script");
    const result = data.result && typeof data.result === "object" ? data.result : {};
    const finalDestination = normalizePublicHttpsUrl(result.url || destination.url);
    if (finalDestination.host !== destination.host) {
      throw new Error("Cloud browser final destination escaped the approved hostname.");
    }
    return {
      title: String(result.title || "").slice(0, 300),
      text: String(result.text || "").slice(0, 12000),
      finalUrl: finalDestination.url.slice(0, 2048),
      approvalId: grant.approvalId,
      reservationId: grant.reservationId,
      browserTimeMs: Number(response.headers.get("X-Browser-Ms-Used")) || null,
    };
  } finally {
    clearTimeout(timer);
    if (sessionId) {
      try {
        await fetchImpl(base + "/devtools/browser/" + encodeURIComponent(sessionId), {
          method: "DELETE",
          headers: { Authorization: "Bearer " + apiToken },
          cache: "no-store", signal: AbortSignal.timeout(5000),
        });
      } catch {
        // Provider idle timeout is the fallback if explicit cleanup fails.
      }
    }
  }
}

export { normalizePublicHttpsUrl };
