/**
 * Cloudflare Browser Run provider adapter.
 *
 * This module is intentionally not wired to a public route yet. Callers must
 * supply a server-side authorization gate backed by authenticated tenant
 * identity, a durable atomic usage ledger, and a fresh owner-approved spend
 * grant. Missing/failed authorization denies before any provider request.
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
  return url.toString();
}

export async function runCloudflareBrowserRead({
  accountId,
  apiToken,
  url,
  authorize,
  fetchImpl = fetch,
  timeoutMs = 20_000,
}) {
  if (typeof authorize !== "function") throw new Error("Cloud browser authorization gate is required.");
  const safeUrl = normalizePublicHttpsUrl(url);
  if (!/^[a-f0-9]{32}$/.test(String(accountId || ""))) throw new Error("Cloud browser provider is not configured.");
  if (typeof apiToken !== "string" || apiToken.length < 20) throw new Error("Cloud browser provider is not configured.");

  // Authorization must reserve the task against an atomic durable ledger before
  // provider usage can occur. It must validate tenant, owner grant, quota and kill switch.
  const grant = await authorize({ provider: "cloudflare-browser-run", operation: "read", url: safeUrl });
  if (!grant || grant.allowed !== true || typeof grant.approvalId !== "string" || !grant.approvalId) {
    throw new Error("Cloud browser request denied by spend authorization.");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(Math.max(timeoutMs, 1000), 20_000));
  try {
    const endpoint = API_BASE + "/" + encodeURIComponent(accountId) + "/browser-run/script";
    const code = "async ({ page }) => { await page.goto(" + JSON.stringify(safeUrl) +
      ", { waitUntil: 'domcontentloaded', timeout: 12000 }); return { title: await page.title(), text: (await page.locator('body').innerText()).slice(0, 12000), url: page.url() }; }";
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + apiToken,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ code, library: "playwright" }),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Cloud browser provider request failed (" + response.status + ").");
    const data = await response.json();
    if (!data || data.success !== true) throw new Error("Cloud browser provider returned an unsuccessful result.");
    return {
      title: String(data.title || "").slice(0, 300),
      text: String(data.text || "").slice(0, 12000),
      finalUrl: safeUrl,
      approvalId: grant.approvalId,
      browserTimeMs: Number(response.headers.get("X-Browser-Ms-Used")) || null,
    };
  } finally {
    clearTimeout(timer);
  }
}

export { normalizePublicHttpsUrl };
