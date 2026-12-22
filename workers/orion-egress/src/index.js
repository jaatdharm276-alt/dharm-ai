const MAX_REQUEST_BYTES = 16 * 1024;
const MAX_RESPONSE_BYTES = 64 * 1024;
const REQUEST_TIMEOUT_MS = 10_000;
const RESERVED_SUFFIXES = [
  ".localhost", ".local", ".internal", ".test", ".example", ".invalid",
  ".onion", ".arpa", ".home.arpa", ".lan", ".corp", ".intranet",
];

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

function normalizeAllowedHosts(value) {
  return new Set(
    String(value || "")
      .split(",")
      .map((host) => host.trim().toLowerCase().replace(/\.+$/, ""))
      .filter(Boolean),
  );
}

function normalizeTarget(value, allowedHosts) {
  if (typeof value !== "string" || value.length === 0 || value.length > 4096) {
    throw new TypeError("A valid destination URL is required.");
  }

  let url;
  try {
    url = new URL(value);
  } catch {
    throw new TypeError("Invalid destination URL.");
  }

  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    (url.port && url.port !== "443")
  ) {
    throw new TypeError("Only HTTPS destinations on port 443 are allowed.");
  }

  // URL canonicalization normalizes non-decimal IPv4 forms before this check.
  // IPv6 literals contain ':' and are rejected here; Cloudflare edge fetch
  // protections additionally block private/reserved resolved destinations.
  if (
    !host ||
    host.split(".").length < 2 ||
    RESERVED_SUFFIXES.some((suffix) => host.endsWith(suffix)) ||
    host === "localhost" ||
    host === "metadata.google" ||
    host === "metadata.google.internal" ||
    /^[0-9.]+$/.test(host) ||
    host.includes(":")
  ) {
    throw new TypeError("Literal IP, local and reserved destinations are denied.");
  }

  if (!allowedHosts.has(host)) {
    throw new TypeError("Destination host is not allowlisted.");
  }

  url.hostname = host;
  url.hash = "";
  return url;
}

async function readBoundedText(stream, maxBytes, label) {
  if (!stream) return "";

  const reader = stream.getReader();
  const chunks = [];
  let size = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new RangeError(`${label} exceeds the ${maxBytes} byte limit.`);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

async function readRequestPayload(request) {
  const contentType = request.headers.get("content-type") || "";
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
    return { error: json({ error: "Content-Type must be application/json." }, 415) };
  }

  const contentLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
    return { error: json({ error: "Request body exceeds the 16 KiB limit." }, 413) };
  }

  let raw;
  try {
    raw = await readBoundedText(request.body, MAX_REQUEST_BYTES, "Request body");
  } catch (error) {
    if (error instanceof RangeError) {
      return { error: json({ error: "Request body exceeds the 16 KiB limit." }, 413) };
    }
    return { error: json({ error: "Unable to read request body." }, 400) };
  }

  try {
    const payload = JSON.parse(raw);
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return { error: json({ error: "JSON body must be an object." }, 400) };
    }
    return { payload };
  } catch {
    return { error: json({ error: "Invalid JSON." }, 400) };
  }
}

export async function handleEgressRequest(request, env, fetchImpl = fetch) {
  if (request.method !== "POST") {
    return json({ error: "Method not allowed." }, 405);
  }

  if (
    !env.ORION_EGRESS_TOKEN ||
    request.headers.get("authorization") !== `Bearer ${env.ORION_EGRESS_TOKEN}`
  ) {
    return json({ error: "Unauthorized." }, 401);
  }

  // Fail closed until the operator has completed the documented Cloudflare
  // edge-protection live verification for this deployed Worker.
  if (env.ORION_EGRESS_PROVIDER_EGRESS_POLICY_VERIFIED !== "true") {
    return json({
      error: "Provider-side egress protection has not been verified; outbound requests are disabled.",
    }, 503);
  }

  const allowedHosts = normalizeAllowedHosts(env.ORION_EGRESS_ALLOWED_HOSTS);
  if (allowedHosts.size === 0) {
    return json({ error: "Egress allowlist is empty; request denied." }, 503);
  }

  const { payload, error } = await readRequestPayload(request);
  if (error) return error;

  let target;
  try {
    target = normalizeTarget(payload.url, allowedHosts);
  } catch (cause) {
    return json({ error: cause.message }, 403);
  }

  try {
    const upstream = await fetchImpl(target.toString(), {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        accept: "text/html,text/plain,application/json;q=0.9,*/*;q=0.1",
        "user-agent": "ORION-Egress/1.0",
      },
    });

    if (upstream.status >= 300 && upstream.status < 400) {
      return json({
        error: "Redirects are disabled; submit an independently approved destination.",
      }, 403);
    }

    const body = await readBoundedText(upstream.body, MAX_RESPONSE_BYTES, "Response body");
    return json({
      status: upstream.status,
      contentType: upstream.headers.get("content-type") || "",
      finalUrl: target.toString(),
      body,
    }, 200);
  } catch (cause) {
    const message = cause?.name === "TimeoutError"
      ? "Upstream request timed out."
      : (cause?.message || "Upstream request failed.");
    return json({ error: message }, 502);
  }
}

export default { fetch: handleEgressRequest };
