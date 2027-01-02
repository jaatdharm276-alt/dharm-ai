import { safeFetch, validatePublicUrl } from "./orion-safe-fetch.mjs";

const MAX_RESPONSE_BYTES = 32_000;
const COMPILER_CACHE_TTL_MS = 10 * 60_000;
let compilerCache = null;
let compilerCacheExpiresAt = 0;
const WANDBOX_API = "https://wandbox.org/api";
const BUILTIN_CONNECTORS = [
  { name: "open-meteo", baseUrl: "https://api.open-meteo.com", auth: "none", allowedPaths: ["/v1/forecast"], allowedQueryKeys: ["latitude", "longitude", "current", "hourly", "daily", "timezone", "forecast_days", "temperature_unit", "wind_speed_unit", "precipitation_unit", "past_days", "start_date", "end_date", "models", "cell_selection"] },
  { name: "open-meteo-geocoding", baseUrl: "https://geocoding-api.open-meteo.com", auth: "none", allowedPaths: ["/v1/search"], allowedQueryKeys: ["name", "count", "language", "format"] },
];

function normalizeConnector(item) {
  if (!item || typeof item !== "object" || Array.isArray(item)) return null;
  if (typeof item.name !== "string" || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(item.name)) return null;
  let base;
  try { base = validatePublicUrl(item.baseUrl); } catch { return null; }
  if (base.pathname !== "/" || base.search || base.hash) return null;
  if (!Array.isArray(item.allowedPaths) || item.allowedPaths.length < 1 || item.allowedPaths.length > 20) return null;
  const allowedPaths = item.allowedPaths.filter((path) =>
    typeof path === "string" && /^\/[A-Za-z0-9._~/-]{1,199}$/.test(path) && !path.startsWith("//") && !path.includes("//") && !path.split("/").some((segment) => segment === "." || segment === "..")
  );
  if (allowedPaths.length !== item.allowedPaths.length) return null;
  if (item.auth !== "none" && !(item.auth === "bearer" && typeof item.tokenEnv === "string" && /^[A-Z][A-Z0-9_]{1,79}$/.test(item.tokenEnv))) return null;
  if (item.auth === "bearer" && !process.env[item.tokenEnv]) return null;
  const allowedQueryKeys = item.allowedQueryKeys === undefined ? [] : item.allowedQueryKeys;
  if (!Array.isArray(allowedQueryKeys) || allowedQueryKeys.length > 30 || allowedQueryKeys.some((key) => typeof key !== "string" || !/^[A-Za-z0-9_.-]{1,60}$/.test(key))) return null;
  return { name: item.name, baseUrl: base.origin, auth: item.auth, tokenEnv: item.tokenEnv || null, allowedPaths, allowedQueryKeys: [...new Set(allowedQueryKeys)] };
}

function getConfiguredConnectors() {
  let raw;
  try { raw = JSON.parse(process.env.DHARM_API_CONNECTORS_JSON || "[]"); } catch { return []; }
  if (!Array.isArray(raw) || raw.length > 20) return [];
  const seen = new Set(BUILTIN_CONNECTORS.map((item) => item.name));
  return raw.map(normalizeConnector).filter((item) => {
    if (!item || seen.has(item.name)) return false;
    seen.add(item.name);
    return true;
  });
}

function boundedJson(response, maxBytes = MAX_RESPONSE_BYTES) {
  return response.text().then((text) => {
    if (response.truncated || text.length > maxBytes) throw new Error("External service response exceeded the size limit.");
    try { return JSON.parse(text); } catch { throw new Error("External service returned invalid JSON."); }
  });
}

export function isTransientWandboxRuntimeFailure(result) {
  const diagnostic = [result?.compiler_error, result?.program_error, result?.program_output]
    .filter((value) => typeof value === "string")
    .join("\n");
  return /OCI runtime error:\s*crun:\s*clone:\s*Resource temporarily unavailable/i.test(diagnostic);
}

function waitForSandboxRetry(ms, signal) {
  if (signal?.aborted) return Promise.reject(signal.reason || new DOMException("Aborted", "AbortError"));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { cleanup(); resolve(); }, ms);
    function cleanup() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    }
    function abort() {
      cleanup();
      reject(signal.reason || new DOMException("Aborted", "AbortError"));
    }
    signal?.addEventListener("abort", abort, { once: true });
  });
}

async function boundedResponseJson(response, maxBytes) {
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > maxBytes) throw new Error("Remote sandbox response exceeded the size limit.");
  const reader = response.body?.getReader();
  if (!reader) return {};
  const chunks = [];
  let total = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error("Remote sandbox response exceeded the size limit.");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(bytes)); }
  catch { throw new Error("Remote sandbox returned invalid JSON."); }
}

export function getDharmCapabilityRegistry() {
  const customConnectors = getConfiguredConnectors();
  const codeEnabled = process.env.DHARM_ENABLE_CODE_EXECUTION === "true";
  const searchEnabled = process.env.ORION_ENABLE_EXTERNAL_SEARCH !== "false";
  return {
    text_chat: { status: process.env.GROQ_API_KEY ? "configured" : "unavailable", mode: "streaming" },
    agent_reasoning: { status: process.env.GROQ_API_KEY ? "configured" : "unavailable", mode: "bounded_agent" },
    web_research: { status: searchEnabled ? "enabled_with_provider_fallback" : "disabled", mode: "read_only", endpoint: "/api/dharm/agent" },
    code_workspace: {
      status: codeEnabled ? "enabled" : "disabled",
      execution: codeEnabled ? "isolated_remote_sandbox" : "disabled",
      languages: codeEnabled ? ["python", "javascript"] : [],
      requiresExplicitOwnerOptIn: true,
      privacy: "Do not send secrets or sensitive source code to third-party execution services.",
    },
    external_api_connectors: {
      status: "configured",
      configuredCount: BUILTIN_CONNECTORS.length + customConnectors.length,
      builtIn: ["open-meteo", "open-meteo-geocoding"],
      mode: "allowlisted_read_only_get",
      customConnectorCount: customConnectors.length,
    },
    voice_input: { status: "browser_native_push_to_talk", requiresUserGesture: true, continuousListening: false, serverTranscription: "unavailable" },
    voice_output: { status: "browser_native", mode: "device_speech_synthesis", requiresUserGesture: true, serverSide: "unavailable", rawAudioStored: false, reason: "Playback uses device/browser-installed voices; availability and language depend on the browser and device." },
    interactive_browser: { status: "not_enabled", reason: "Server-side network egress isolation is not yet verified." },
    identity_isolation: { status: "enabled", product: "DHARM AI", unsolicitedProductPromotion: false },
  };
}

async function getWandboxCompilers(signal) {
  if (compilerCache && Date.now() < compilerCacheExpiresAt) return compilerCache;
  const response = await fetch(WANDBOX_API + "/list.json", {
    headers: { Accept: "application/json" }, cache: "no-store", redirect: "error", signal,
  });
  if (!response.ok) throw new Error("Remote compiler catalogue returned HTTP " + response.status + ".");
  const compilers = await boundedResponseJson(response, 1_000_000);
  if (!Array.isArray(compilers)) throw new Error("Remote compiler catalogue has an invalid format.");
  compilerCache = compilers;
  compilerCacheExpiresAt = Date.now() + COMPILER_CACHE_TTL_MS;
  return compilers;
}

export async function executeDharmCode(args, signal) {
  if (process.env.DHARM_ENABLE_CODE_EXECUTION !== "true") {
    return { status: "disabled", error: "Remote code execution is disabled by the server owner." };
  }
  const language = args.language;
  const code = args.code;
  if (!["python", "javascript"].includes(language)) throw new Error("Only Python and JavaScript are supported in the remote code workspace.");
  if (typeof code !== "string" || !code.trim() || code.length > 8_000) throw new Error("Code must contain 1–8,000 characters.");
  const stdin = typeof args.stdin === "string" ? args.stdin : "";
  if (stdin.length > 2_000) throw new Error("stdin exceeds the 2,000 character limit.");
  const timeoutSignal = AbortSignal.timeout(12_000);
  const requestSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
  let compilers;
  try { compilers = await getWandboxCompilers(requestSignal); }
  catch (error) { return { status: "unavailable", error: "Remote compiler catalogue is unavailable: " + String(error?.message || "request failed").slice(0, 240) }; }
  const languageName = language === "python" ? "Python" : "JavaScript";
  const compiler = Array.isArray(compilers)
    ? compilers.find((item) => item.language === languageName && typeof item.name === "string" && !/head|experimental/i.test(item.name))
      || compilers.find((item) => item.language === languageName && typeof item.name === "string")
    : null;
  if (!compiler) return { status: "unavailable", error: "No supported compiler is currently listed for " + languageName + "." };
  let result;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await fetch(WANDBOX_API + "/compile.json", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ compiler: compiler.name, code, stdin, save: false }),
      cache: "no-store", redirect: "error", signal: requestSignal,
    });
    if (!response.ok) return { status: "unavailable", httpStatus: response.status, error: "Remote sandbox execution returned HTTP " + response.status + "." };
    result = await boundedResponseJson(response, 24_000);
    if (!isTransientWandboxRuntimeFailure(result) || attempt === 2) break;
    await waitForSandboxRetry(attempt === 0 ? 350 : 900, requestSignal);
  }
  const exitCode = Number.parseInt(result.status, 10);
  return {
    status: "executed_in_remote_sandbox",
    language,
    version: compiler.version || compiler.name,
    stdout: String(result.program_output || "").slice(0, 8_000),
    stderr: String(result.program_error || "").slice(0, 4_000),
    compileError: String(result.compiler_error || "").slice(0, 4_000),
    compileOutput: String(result.compiler_output || "").slice(0, 2_000),
    exitCode: Number.isInteger(exitCode) ? exitCode : null,
    signal: result.signal || null,
    note: "Executed in an isolated remote sandbox, not on the DHARM AI application server. Never send secrets or sensitive source code to external execution services.",
  };
}

export async function callDharmExternalConnector(args, signal) {
  const connector = [...BUILTIN_CONNECTORS, ...getConfiguredConnectors()].find((item) => item.name === args.connector);
  if (!connector) throw new Error("This external API connector is not configured.");
  const base = validatePublicUrl(connector.baseUrl);
  const path = typeof args.path === "string" ? args.path : "/";
  if (!/^\/[A-Za-z0-9._~/-]{1,299}$/.test(path) || path.startsWith("//") || path.includes("//") || path.split("/").some((segment) => segment === "." || segment === "..")) throw new Error("Connector path is invalid.");
  if (!connector.allowedPaths.some((prefix) => path === prefix || path.startsWith(prefix.endsWith("/") ? prefix : prefix + "/"))) {
    throw new Error("This path is not allowlisted for the selected connector.");
  }
  const url = new URL(path, base);
  if (url.origin !== base.origin) throw new Error("Connector path escaped the configured origin.");
  const query = args.query && typeof args.query === "object" && !Array.isArray(args.query) ? args.query : {};
  if (connector.name === "open-meteo" && (typeof query.latitude !== "string" || !query.latitude.trim() || typeof query.longitude !== "string" || !query.longitude.trim() || !Number.isFinite(Number(query.latitude)) || !Number.isFinite(Number(query.longitude)) || Number(query.latitude) < -90 || Number(query.latitude) > 90 || Number(query.longitude) < -180 || Number(query.longitude) > 180)) {
    throw new Error("Open-Meteo forecast requires valid latitude and longitude coordinates.");
  }
  if (connector.name === "open-meteo-geocoding" && (typeof query.name !== "string" || query.name.trim().length < 2)) {
    throw new Error("Open-Meteo geocoding requires a place name of at least two characters.");
  }
  for (const [key, value] of Object.entries(query)) {
    if (!connector.allowedQueryKeys.includes(key)) throw new Error("This query parameter is not allowlisted for the selected connector.");
    if (!/^[A-Za-z0-9_.-]{1,60}$/.test(key) || typeof value !== "string" || value.length > 300) throw new Error("Connector query parameters must be short strings.");
    url.searchParams.set(key, value);
  }
  if (connector.name === "open-meteo" && !url.searchParams.has("current") && !url.searchParams.has("hourly") && !url.searchParams.has("daily")) {
    url.searchParams.set("current", "temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m");
  }
  if (connector.name === "open-meteo" && !url.searchParams.has("timezone")) url.searchParams.set("timezone", "auto");
  const token = connector.auth === "bearer" ? process.env[connector.tokenEnv] : null;
  const response = await safeFetch(url.toString(), {
    headers: token ? { Accept: "application/json", Authorization: "Bearer " + token } : { Accept: "application/json" },
    signal,
    timeoutMs: 8_000,
    maxBytes: MAX_RESPONSE_BYTES,
    maxRedirects: 0,
    allowAuthorization: Boolean(token),
  });
  if (!response.ok) return { status: "failed", httpStatus: response.status, error: "Configured API connector returned an unsuccessful response." };
  const contentType = response.headers.get("content-type") || "";
  if (!/application\/(?:[\w.+-]*\+)?json/i.test(contentType)) throw new Error("Configured API connector did not return JSON.");
  return {
    status: "success",
    httpStatus: response.status,
    data: await boundedJson(response),
    source: url.origin + url.pathname,
  };
}
