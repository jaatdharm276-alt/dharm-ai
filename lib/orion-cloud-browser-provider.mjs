/**
 * Cloudflare Browser Run provider adapter.
 *
 * Deliberately not exposed through a public route until authenticated tenant
 * identity and a durable owner-approved atomic spend ledger are connected.
 * DNS checks and same-host request interception are defense in depth only:
 * they do not pin the provider's resolved socket IP and are not a complete
 * SSRF boundary. Provider-side private-IP egress enforcement is still required.
 */
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

const API_BASE = "https://api.cloudflare.com/client/v4/accounts";
const BLOCKED_NETWORKS = new BlockList();

for (const [address, prefix, family] of [
  ["0.0.0.0", 8, "ipv4"], ["10.0.0.0", 8, "ipv4"],
  ["100.64.0.0", 10, "ipv4"], ["127.0.0.0", 8, "ipv4"],
  ["169.254.0.0", 16, "ipv4"], ["172.16.0.0", 12, "ipv4"],
  ["192.0.0.0", 24, "ipv4"], ["192.0.2.0", 24, "ipv4"],
  ["192.88.99.0", 24, "ipv4"],
  ["192.168.0.0", 16, "ipv4"], ["198.18.0.0", 15, "ipv4"],
  ["198.51.100.0", 24, "ipv4"], ["203.0.113.0", 24, "ipv4"],
  ["224.0.0.0", 4, "ipv4"], ["240.0.0.0", 4, "ipv4"],
  ["::", 128, "ipv6"], ["::1", 128, "ipv6"],
  ["64:ff9b::", 96, "ipv6"],
  ["64:ff9b:1::", 48, "ipv6"], ["100::", 64, "ipv6"],
  ["2001::", 23, "ipv6"], [ "2001:db8::", 32, "ipv6"],
  ["2002::", 16, "ipv6"], ["fc00::", 7, "ipv6"],
  ["fe80::", 10, "ipv6"], ["ff00::", 8, "ipv6"],
]) BLOCKED_NETWORKS.addSubnet(address, prefix, family);

function isNonPublicAddress(address) {
  const family = isIP(address);
  if (!family) return true;
  if (family === 6 && address.toLowerCase().startsWith("::ffff:")) {
    const mapped = address.slice(7);
    if (isIP(mapped) === 4) return isNonPublicAddress(mapped);
    const words = mapped.split(":");
    if (words.length === 2 && words.every((word) => /^[0-9a-f]{1,4}$/i.test(word))) {
      const high = Number.parseInt(words[0], 16);
      const low = Number.parseInt(words[1], 16);
      return isNonPublicAddress([high >> 8, high & 255, low >> 8, low & 255].join("."));
    }
    return true;
  }
  return BLOCKED_NETWORKS.check(address, family === 4 ? "ipv4" : "ipv6");
}

async function assertPublicDnsResolution(host, lookupImpl) {
  let records;
  try {
    records = await lookupImpl(host, { all: true, verbatim: true });
  } catch {
    throw new TypeError("Browser destination DNS resolution failed; request denied.");
  }
  if (!Array.isArray(records) || records.length === 0 ||
      records.some((record) => !record || isNonPublicAddress(record.address))) {
    throw new TypeError("Browser destination resolves to a private, reserved or invalid IP; request denied.");
  }
}

function normalizePublicHttpsUrl(value) {
  let url;
  try { url = new URL(String(value || "")); } catch { throw new TypeError("A valid public HTTPS URL is required."); }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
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
  fetchImpl = fetch, lookupImpl = lookup, timeoutMs = 20_000,
}) {
  if (typeof authorize !== "function") throw new Error("Cloud browser authorization gate is required.");
  if (typeof tenantId !== "string" || !tenantId || typeof idempotencyKey !== "string" || !idempotencyKey) {
    throw new Error("Authenticated tenant and idempotent task identity are required.");
  }
  const destination = normalizePublicHttpsUrl(url);
  if (!/^[a-f0-9]{32}$/.test(String(accountId || ""))) throw new Error("Cloud browser provider is not configured.");
  if (typeof apiToken !== "string" || apiToken.length < 20) throw new Error("Cloud browser provider is not configured.");

  // Reject DNS answers containing any non-public address. This preflight is
  // defense-in-depth; it does not pin Cloudflare's later socket resolution.
  await assertPublicDnsResolution(destination.host, lookupImpl);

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

    const code = "async ({ page }) => { " +
      "const approvedHost = " + JSON.stringify(destination.host) + "; " +
      "await page.route('**/*', async (route) => { " +
      "try { const requestUrl = new URL(route.request().url()); " +
      "const requestHost = requestUrl.hostname.toLowerCase().replace(/\\.+$/, ''); " +
      "if (requestUrl.protocol !== 'https:' || requestHost !== approvedHost) return route.abort(); " +
      "return route.continue(); } catch { return route.abort(); } }); " +
      "await page.goto(" + JSON.stringify(destination.url) +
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

export { normalizePublicHttpsUrl, assertPublicDnsResolution };
