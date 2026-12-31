import { isIP } from "node:net";
const MAX_OCR_BYTES = 12 * 1024 * 1024;
const MAX_OCR_TEXT = 250_000;

function getOcrConfig(env = process.env) {
  const endpoint = String(env.DHARM_OCR_ENDPOINT || "").trim();
  const apiKey = String(env.DHARM_OCR_API_KEY || "").trim();
  if (!endpoint || !apiKey) return null;
  let url;
  try { url = new URL(endpoint); } catch { throw new TypeError("DHARM_OCR_ENDPOINT must be a valid HTTPS URL."); }
  const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (url.protocol !== "https:" || url.username || url.password || url.hash ||
      isIP(hostname) || hostname === "localhost" || hostname.endsWith(".localhost") ||
      hostname.endsWith(".local") || hostname.endsWith(".internal")) {
    throw new TypeError("OCR endpoint must be a public HTTPS host without credentials or a fragment.");
  }
  return { endpoint: url.toString(), apiKey };
}

export function isDharmOcrConfigured(env = process.env) {
  return Boolean(env.DHARM_OCR_ENDPOINT && env.DHARM_OCR_API_KEY);
}

export async function extractScannedDocumentWithOcr({ buffer, filename, mimeType = "application/pdf" } = {}, { env = process.env, fetchImpl = fetch } = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 1 || buffer.length > MAX_OCR_BYTES) {
    throw new RangeError("OCR input must be between 1 byte and 12 MB.");
  }
  if (!["application/pdf", "image/png", "image/jpeg", "image/tiff"].includes(mimeType)) {
    throw new TypeError("OCR supports PDF, PNG, JPEG and TIFF input.");
  }
  const config = getOcrConfig(env);
  if (!config) {
    throw Object.assign(new Error("Scanned-document OCR is not configured."), { code: "DHARM_OCR_NOT_CONFIGURED" });
  }
  const response = await fetchImpl(config.endpoint, {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + config.apiKey,
      "Content-Type": "application/json",
      "Accept": "application/json",
    },
    body: JSON.stringify({
      filename: String(filename || "scanned-document").slice(0, 255),
      mimeType,
      contentBase64: buffer.toString("base64"),
    }),
    signal: AbortSignal.timeout(25_000),
    cache: "no-store",
    redirect: "error",
  });
  if (!response.ok) {
    throw Object.assign(new Error("OCR provider request failed."), {
      code: response.status === 429 ? "DHARM_OCR_RATE_LIMITED" : "DHARM_OCR_PROVIDER_ERROR",
      providerStatus: response.status,
    });
  }
  const payload = await response.json();
  const text = typeof payload?.text === "string" ? payload.text.trim() : "";
  if (!text) throw Object.assign(new Error("OCR provider returned no text."), { code: "DHARM_OCR_EMPTY_RESULT" });
  if (text.length > MAX_OCR_TEXT) throw new RangeError("OCR output exceeds the 250,000 character limit.");
  return text;
}

export function getDharmOcrReadiness(env = process.env) {
  return { configured: isDharmOcrConfigured(env) };
}
