import { isIP } from "node:net";

const MAX_URL_LENGTH = 2048;
const BLOCKED_HOSTS = new Set(["localhost", "metadata.google.internal", "metadata.google"]);
const PRIVATE_IPV4 = [
  /^0\./, /^10\./, /^127\./, /^169\.254\./, /^192\.168\./,
  /^172\.(?:1[6-9]|2\d|3[01])\./, /^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,
  /^192\.88\.99\./, /^198\.1[89]\./, /^192\.0\.0\./, /^192\.0\.2\./,
  /^198\.51\.100\./, /^203\.0\.113\./, /^22[4-9]\./, /^23\d\./,
  /^24\d\./, /^25[0-5]\./,
];

function isPrivateIp(host) {
  const version = isIP(host);
  if (version === 4) return PRIVATE_IPV4.some((pattern) => pattern.test(host));
  if (version === 6) {
    const normalized = host.toLowerCase();
    return normalized === "::" || normalized === "::1" ||
      normalized.startsWith("fc") || normalized.startsWith("fd") ||
      /^fe[89ab]/.test(normalized) || normalized.startsWith("ff") ||
      normalized.startsWith("::ffff:") || normalized.startsWith("2001:db8:") ||
      normalized.startsWith("2001:0:") || normalized.startsWith("2001:2:");
  }
  return false;
}

export function validateBrowserUrl(value) {
  const raw = String(value ?? "").trim();
  if (!raw || raw.length > MAX_URL_LENGTH) return { allowed: false, reason: "URL is missing or too long." };
  let url;
  try { url = new URL(raw); } catch { return { allowed: false, reason: "A valid absolute URL is required." }; }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (url.protocol !== "https:" && url.protocol !== "http:") return { allowed: false, reason: "Only HTTP and HTTPS pages are supported." };
  if (url.username || url.password) return { allowed: false, reason: "URLs containing embedded credentials are blocked." };
  if (url.port && !["80", "443"].includes(url.port)) return { allowed: false, reason: "Non-standard ports are blocked." };
  if (!host || BLOCKED_HOSTS.has(host) || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".test")) {
    return { allowed: false, reason: "Local and internal hosts are blocked." };
  }
  if (isPrivateIp(host)) return { allowed: false, reason: "Private, loopback, link-local and reserved IP addresses are blocked." };
  if (isIP(host) === 6 && host.startsWith("::ffff:")) return { allowed: false, reason: "IPv4-mapped IPv6 addresses are blocked." };
  url.hash = "";
  return { allowed: true, url: url.toString(), origin: url.origin };
}

export function validateBrowserRedirect(fromUrl, toUrl) {
  const from = validateBrowserUrl(fromUrl);
  const to = validateBrowserUrl(toUrl);
  if (!from.allowed || !to.allowed) return { allowed: false, reason: to.reason || from.reason };
  if (new URL(from.url).origin !== new URL(to.url).origin) {
    return { allowed: false, reason: "Cross-origin redirects require a fresh user-approved navigation." };
  }
  return { allowed: true, url: to.url };
}

const BROWSER_ACTIONS = new Set(["navigate", "extract_text", "screenshot", "click", "type", "download"]);
const HIGH_IMPACT_ACTIONS = new Set(["click", "type", "download"]);

export function authorizeBrowserAction({ action, approvedOrigin, targetUrl, userApproved = false, authenticated = false } = {}) {
  if (!BROWSER_ACTIONS.has(action)) return { allowed: false, reason: "Unsupported browser action." };
  const target = validateBrowserUrl(targetUrl);
  if (!target.allowed) return target;
  if (approvedOrigin && approvedOrigin !== target.origin) return { allowed: false, reason: "The target origin is outside the approved browser scope." };
  if (authenticated) return { allowed: false, reason: "Authenticated sessions are not enabled in this browser capability." };
  if (HIGH_IMPACT_ACTIONS.has(action) && userApproved !== true) {
    return { allowed: false, reason: "This action requires explicit approval for this exact action and page." };
  }
  return { allowed: true, origin: target.origin, action };
}

const FILE_TYPES = new Map([
  [".txt", new Set(["text/plain"])], [".md", new Set(["text/markdown", "text/plain"])],
  [".json", new Set(["application/json"])], [".csv", new Set(["text/csv", "text/plain"])],
  [".pdf", new Set(["application/pdf"])], [".png", new Set(["image/png"])],
  [".jpg", new Set(["image/jpeg"])], [".jpeg", new Set(["image/jpeg"])],
  [".webp", new Set(["image/webp"])], [".docx", new Set(["application/vnd.openxmlformats-officedocument.wordprocessingml.document"])],
  [".xlsx", new Set(["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"])],
]);

export function validateWorkspacePath(value) {
  const raw = String(value ?? "");
  if (!raw || raw.length > 240 || raw.includes("\\") || raw.startsWith("/") || /^[a-z]:/i.test(raw)) {
    return { allowed: false, reason: "A relative workspace path is required." };
  }
  const parts = raw.split("/");
  if (parts.some((part) =>
    !part || part === "." || part === ".." || part.startsWith(".") ||
    /[\u0000-\u001f\u007f:]/.test(part) || /[. ]$/.test(part) || part.length > 120
  )) {
    return { allowed: false, reason: "Hidden, empty and traversal path segments are blocked." };
  }
  if (parts.some((part) => /secret|credential|private[-_]?key/i.test(part) || /^\.env/i.test(part))) {
    return { allowed: false, reason: "Secret and environment files are blocked." };
  }
  return { allowed: true, path: parts.join("/") };
}

export function validateWorkspaceFile({ path, mimeType, sizeBytes, maxBytes = 10 * 1024 * 1024 } = {}) {
  const safePath = validateWorkspacePath(path);
  if (!safePath.allowed) return safePath;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || maxBytes > 10 * 1024 * 1024) {
    return { allowed: false, reason: "Workspace size limit must be a positive integer no greater than 10 MiB." };
  }
  const extension = safePath.path.slice(safePath.path.lastIndexOf(".")).toLowerCase();
  const normalizedMime = String(mimeType || "").trim().toLowerCase();
  const allowedMimes = FILE_TYPES.get(extension);
  if (!allowedMimes || !allowedMimes.has(normalizedMime)) {
    return { allowed: false, reason: "File type is unsupported or does not match its extension." };
  }
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 0 || sizeBytes > maxBytes) {
    return { allowed: false, reason: "File size is invalid or exceeds the workspace limit." };
  }
  return { allowed: true, path: safePath.path, mimeType: normalizedMime, sizeBytes };
}

export function authorizeWorkspaceAction({ action, ownerId, requesterId, workspaceId, expectedWorkspaceId, permission = "read" } = {}) {
  if (!["read", "search", "create", "edit", "export", "delete"].includes(action)) {
    return { allowed: false, reason: "Unsupported workspace action." };
  }
  if (!ownerId || !requesterId || ownerId !== requesterId || !workspaceId || workspaceId !== expectedWorkspaceId) {
    return { allowed: false, reason: "Workspace access denied: user or workspace scope mismatch." };
  }
  const required = ["read", "search"].includes(action) ? "read" : action === "delete" ? "delete" : "write";
  const levels = { read: 1, write: 2, delete: 3 };
  if ((levels[permission] || 0) < levels[required]) {
    return { allowed: false, reason: "The granted workspace permission is insufficient for this action." };
  }
  return { allowed: true, action, workspaceId };
}
