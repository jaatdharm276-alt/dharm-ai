import { isIP } from "node:net";

const MAX_RESPONSE_BYTES = 32_000;
const PISTON_ENDPOINT = "https://emkc.org/api/v2/piston/execute";

function safeHttpsUrl(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return null;
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || isIP(host.replace(/^\[|\]$/g, ""))) return null;
  return url;
}

async function boundedJson(response, maxBytes = MAX_RESPONSE_BYTES) {
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > maxBytes) throw new Error("External service response exceeded the size limit.");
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
      throw new Error("External service response exceeded the size limit.");
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder().decode(bytes));
}

const BUILTIN_CONNECTORS = [
  { name: "open-meteo", baseUrl: "https://api.open-meteo.com", auth: "none", allowedPaths: ["/v1/forecast"] },
];

export function getDharmCapabilityRegistry() {
  let connectorCount = BUILTIN_CONNECTORS.length;
  try {
    const config = JSON.parse(process.env.DHARM_API_CONNECTORS_JSON || "[]");
    if (Array.isArray(config)) connectorCount = config.filter((item) =>
      item && typeof item.name === "string" && typeof item.baseUrl === "string" &&
      (item.auth === "none" || (typeof item.tokenEnv === "string" && process.env[item.tokenEnv]))
    ).length + BUILTIN_CONNECTORS.length;
  } catch { /* Invalid connector configuration is treated as unavailable. */ }
  return {
    text_chat: { status: process.env.GROQ_API_KEY ? "configured" : "unavailable", mode: "streaming" },
    web_research: { status: process.env.ORION_ENABLE_EXTERNAL_SEARCH === "false" ? "disabled" : "enabled_with_provider_fallback", endpoint: "/api/dharm/agent", tool: "search_web" },
    code_workspace: { status: "ci_runtime_test_pending", provider: "Piston API", languages: ["python", "javascript"], endpoint: "https://emkc.org/api/v2/piston/execute" },
    external_api_connectors: { status: connectorCount ? "configured" : "not_configured", configuredCount: connectorCount, mode: "allowlisted_read_only" },
    identity_isolation: { status: "enabled", product: "DHARM AI", unsolicitedProductPromotion: false },
  };
}

export async function executeDharmCode(args, signal) {
  const language = args.language;
  const code = args.code;
  if (!["python", "javascript"].includes(language)) throw new Error("Only Python and JavaScript are supported in the isolated code workspace.");
  if (typeof code !== "string" || !code.trim() || code.length > 8_000) throw new Error("Code must contain 1–8,000 characters.");
  const stdin = typeof args.stdin === "string" ? args.stdin : "";
  if (stdin.length > 2_000) throw new Error("stdin exceeds the 2,000 character limit.");
  const timeoutSignal = AbortSignal.timeout(12_000);
  const requestSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
  const response = await fetch(PISTON_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      language,
      version: "*",
      files: [{ name: language === "python" ? "main.py" : "main.js", content: code }],
      stdin,
      args: [],
      compile_timeout: 5_000,
      run_timeout: 5_000,
      compile_memory_limit: 64_000_000,
      run_memory_limit: 64_000_000,
    }),
    cache: "no-store",
    signal: requestSignal,
  });
  if (!response.ok) {
    let providerMessage = "";
    try { providerMessage = (await response.text()).slice(0, 1200); } catch {}
    return { status: "unavailable", httpStatus: response.status, error: "The isolated code sandbox returned HTTP " + response.status + ".", providerMessage };
  }
  const result = await boundedJson(response, 24_000);
  return {
    status: "executed_in_remote_sandbox",
    language,
    version: result.version || null,
    stdout: String(result.run?.stdout || "").slice(0, 8_000),
    stderr: String(result.run?.stderr || "").slice(0, 4_000),
    exitCode: Number.isInteger(result.run?.code) ? result.run.code : null,
    signal: result.run?.signal || null,
    compile: result.compile ? { stdout: String(result.compile.stdout || "").slice(0, 2_000), stderr: String(result.compile.stderr || "").slice(0, 2_000), code: result.compile.code } : null,
    note: "Executed by a separate remote sandbox, not on the DHARM AI application server. Do not use this for secrets or trusted production builds.",
  };
}

export async function callDharmExternalConnector(args, signal) {
  let connectors;
  try { connectors = JSON.parse(process.env.DHARM_API_CONNECTORS_JSON || "[]"); } catch { connectors = []; }
  if (!Array.isArray(connectors)) throw new Error("DHARM_API_CONNECTORS_JSON must be a JSON array.");
  const connector = [...BUILTIN_CONNECTORS, ...connectors].find((item) => item && item.name === args.connector);
  if (!connector) throw new Error("This external API connector is not configured.");
  const token = connector.auth === "none" ? null : process.env[connector.tokenEnv];
  if (connector.auth !== "none" && !token) throw new Error("The server-side credential for this connector is not configured.");
  const base = safeHttpsUrl(connector.baseUrl);
  if (!base) throw new Error("Connector base URL must be a public HTTPS URL.");
  const path = typeof args.path === "string" ? args.path : "/";
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("..") || path.includes("\\") || path.length > 300) throw new Error("Connector path is invalid.");
  const allowedPaths = Array.isArray(connector.allowedPaths) ? connector.allowedPaths : [];
  if (!allowedPaths.some((prefix) => typeof prefix === "string" && (path === prefix || path.startsWith(prefix.endsWith("/") ? prefix : prefix + "/")))) {
    throw new Error("This path is not allowlisted for the selected connector.");
  }
  const url = new URL(path, base);
  if (url.origin !== base.origin) throw new Error("Connector path escaped the configured origin.");
  const query = args.query && typeof args.query === "object" && !Array.isArray(args.query) ? args.query : {};
  for (const [key, value] of Object.entries(query)) {
    if (!/^[A-Za-z0-9_.-]{1,60}$/.test(key) || typeof value !== "string" || value.length > 300) throw new Error("Connector query parameters must be short strings.");
    url.searchParams.set(key, value);
  }
  const timeoutSignal = AbortSignal.timeout(8_000);
  const requestSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;
  const response = await fetch(url, {
    method: "GET",
    headers: token ? { Accept: "application/json", Authorization: "Bearer " + token } : { Accept: "application/json" },
    cache: "no-store",
    redirect: "error",
    signal: requestSignal,
  });
  if (!response.ok) return { status: "failed", httpStatus: response.status, error: "Configured API connector returned an unsuccessful response." };
  return { status: "success", httpStatus: response.status, data: await boundedJson(response), source: url.origin + url.pathname };
}
