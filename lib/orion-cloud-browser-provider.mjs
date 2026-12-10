/**
 * Cloudflare Browser Run provider adapter.
 *
 * Not wired to a public route until an authenticated tenant identity, durable
 * atomic usage ledger, and fresh owner-approved spend grant are connected.
 * All failures are closed; each acquired session is explicitly destroyed.
 */
const API_BASE = "https://api.cloudflare.com/client/v4/accounts";

function normalizePublicHttpsUrl(value) {
  let url;
  try { url = new URL(String(value || "")); } catch { throw new TypeError("A valid public HTTPS URL is required."); }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) {
    throw new TypeError("Only public HTTPS URLs on the default port are allowed.");
  }
  if (!host || host === "localhost" || host.endsWith(".localhost") ||
      host.endsWith(".local") || host.endsWith(".internal") ||
      host.endsWith(".test") || host.endsWith(".example") ||
      host.endsWith(".invalid") || host.endsWith(".onion") ||
      /^\d+(?:\.\d+){0,3}$/.test(host) || host.includes(":")) {
    throw new TypeError("Private, literal-IP and reserved browser destinations are blocked.");
  }
  return { url: url.toString(), host };
}

async function readJsonResponse(response, label) {
  if (!response.ok) throw new Error(label + " failed (" + response.status + ").");
  const data = await response.json();
  if (!data || data.success !== true) throw new Error(label + " returned an unsuccessful result.");
  return data;
}

export async function runCloudflareBrowserRead({
  accountId,
  apiToken,
  url,
  tenantId,
  idempotencyKey,
  authorize,
  fetchImpl = fetch,
  timeoutMs = 20_000,
}) {
  if (typeof authorize !== "function") throw new Error("Cloud browser authorization gate is required.");
  if (typeof tenantId !== "string" || !tenantId || typeof idempotencyKey !== "string" || !idempotencyKey) {
    throw new Error("Authenticated tenant and idempotent task identity are required.");
  }
  const destination = normalizePublicHttpsUrl(url);
  if (!/^[a-f0-9]{32}$/.test(String(accountId || ""))) throw new Error("Cloud browser provider is not configured.");
  if (typeof apiToken !== "string" || apiToken.length < 20) throw new Error("Cloud browser provider is not configured.");

  // Must reserve the task in a durable atomic ledger and validate tenant,
  // owner approval, quota, expiry and global kill switch before provider usage.
  const grant = await authorize({ provider: "cloudflare-browser-run", operation: "read", tenantId, idempotencyKey, url: destination.url });
  if (!grant || grant.allowed !== true || typeof grant.approvalId !== "string" || !grant.approvalId) {
    throw new Error("Cloud browser request denied by spend authorization.");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(Math.max(timeoutMs, 1000), 20_000));
  const base = API_BASE + "/" + encodeURIComponent(accountId) + "/browser-run";
  const headers = { Authorization: "Bearer " + apiToken, "Content-Type": "application/json" };
  let sessionId = null;
  try {
    // Cloudflare session guardrails restrict every browser HTTP(S) request to
    // the exact approved host, including redirects, scripts and subresources.
    const acquiredResponse = await fetchImpl(base + "/devtools/browser?targets=true", {
      method: "POST",
      headers,
      body: JSON.stringify({ guardrails: { allowedDomains: [destination.host] } }),
      signal: controller.signal,
      cache: "no-store",
    });
    const acquired = await readJsonResponse(acquiredResponse, "Cloud browser session acquisition");
    sessionId = String(acquired.sessionId || acquired.result?.sessionId || "");
    if (!/^[a-f0-9-]{20,64}$/i.test(sessionId)) throw new Error("Cloud browser did not return a valid session identifier.");

    const code = "async ({ page }) => { await page.goto(" + JSON.stringify(destination.url) +
      ", { waitUntil: 'domcontentloaded', timeout: 12000 }); return { title: await page.title(), text: (await page.locator('body').innerText()).slice(0, 12000), url: page.url() }; }";
    const response = await fetchImpl(base + "/script/" + encodeURIComponent(sessionId), {
      method: "POST",
      headers,
      body: JSON.stringify({ code, library: "playwright", timeout: 15000 }),
      signal: controller.signal,
      cache: "no-store",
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
      browserTimeMs: Number(response.headers.get("X-Browser-Ms-Used")) || null,
    };
  } finally {
    clearTimeout(timer);
    if (sessionId) {
      // Session lifetime is billable; always attempt explicit closure.
      try {
        await fetchImpl(base + "/devtools/browser/" + encodeURIComponent(sessionId), {
          method: "DELETE",
          headers: { Authorization: "Bearer " + apiToken },
          cache: "no-store",
          signal: AbortSignal.timeout(5000),
        });
      } catch {
        // Do not mask the primary result/error; provider idle timeout remains a fallback.
      }
    }
  }
}

export { normalizePublicHttpsUrl };
