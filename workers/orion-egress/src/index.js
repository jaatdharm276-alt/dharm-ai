const MAX_RESPONSE_BYTES = 64 * 1024;
const RESERVED_SUFFIXES = [".localhost", ".local", ".internal", ".test", ".example", ".invalid", ".onion", ".arpa", ".home.arpa", ".lan", ".corp", ".intranet"];

function normalizeTarget(value, allowedHosts) {
  let url;
  try { url = new URL(String(value || "")); } catch { throw new TypeError("Invalid destination URL."); }
  const host = url.hostname.toLowerCase().replace(/^\\[|\\]$/g, "").replace(/\\.+$/, "");
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443"))
    throw new TypeError("Only HTTPS destinations on port 443 are allowed.");
  if (!host || host.split(".").length < 2 || RESERVED_SUFFIXES.some((suffix) => host.endsWith(suffix)) ||
      host === "localhost" || host === "metadata.google" || host === "metadata.google.internal" ||
      /^[0-9.]+$/.test(host) || host.includes(":"))
    throw new TypeError("Literal IP, local and reserved destinations are denied.");
  if (!allowedHosts.has(host)) throw new TypeError("Destination host is not allowlisted.");
  url.hostname = host;
  url.hash = "";
  return url;
}

function json(body, status) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

async function readBounded(response) {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) { await reader.cancel(); throw new Error("Response exceeds 64 KiB limit."); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder().decode(bytes);
}

export async function handleEgressRequest(request, env, fetchImpl = fetch) {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  if (!env.ORION_EGRESS_TOKEN || request.headers.get("authorization") !== "Bearer " + env.ORION_EGRESS_TOKEN)
    return json({ error: "Unauthorized." }, 401);
  // Cloudflare fetch() does not expose/pin the resolved socket IP. Keep all outbound
  // traffic disabled until an independently enforced provider-side egress policy
  // and live negative tests have been verified by the operator.
  if (env.ORION_EGRESS_PROVIDER_EGRESS_POLICY_VERIFIED !== "true")
    return json({ error: "Provider-side egress isolation is not verified; outbound requests are disabled." }, 503);
  const allowedHosts = new Set(String(env.ORION_EGRESS_ALLOWED_HOSTS || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean));
  if (allowedHosts.size === 0) return json({ error: "Egress allowlist is empty; request denied." }, 503);
  let payload;
  try { payload = await request.json(); } catch { return json({ error: "Invalid JSON." }, 400); }
  let target;
  try { target = normalizeTarget(payload?.url, allowedHosts); } catch (error) { return json({ error: error.message }, 403); }
  try {
    const upstream = await fetchImpl(target.toString(), {
      method: "GET", redirect: "manual", signal: AbortSignal.timeout(10000),
      headers: { "accept": "text/html,text/plain,application/json;q=0.9,*/*;q=0.1", "user-agent": "ORION-Egress/1.0" },
    });
    if (upstream.status >= 300 && upstream.status < 400)
      return json({ error: "Redirects are disabled; submit an independently approved destination." }, 403);
    const body = await readBounded(upstream);
    return json({ status: upstream.status, contentType: upstream.headers.get("content-type") || "", finalUrl: target.toString(), body }, 200);
  } catch (error) {
    return json({ error: error?.name === "TimeoutError" ? "Upstream request timed out." : (error?.message || "Upstream request failed.") }, 502);
  }
}

export default { fetch: handleEgressRequest };
