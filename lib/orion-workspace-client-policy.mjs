const MAX_URL_LENGTH = 2048;
const BLOCKED_HOSTS = new Set(["localhost", "metadata.google.internal", "metadata.google"]);
const PRIVATE_V4 = [/^0\./,/^10\./,/^127\./,/^169\.254\./,/^192\.168\./,/^172\.(?:1[6-9]|2\d|3[01])\./,/^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./,/^192\.88\.99\./,/^198\.1[89]\./,/^192\.0\.0\./,/^192\.0\.2\./,/^198\.51\.100\./,/^203\.0\.113\./,/^22[4-9]\./,/^23\d\./,/^24\d\./,/^25[0-5]\./];
export function validateWorkspaceBrowserUrl(value) {
  const raw = String(value ?? "").trim();
  if (!raw || raw.length > MAX_URL_LENGTH) return { allowed: false, reason: "Enter a valid public website URL." };
  let url;
  try { url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(raw) ? raw : "https://" + raw); }
  catch { return { allowed: false, reason: "That URL is not valid." }; }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || (url.port && !["80", "443"].includes(url.port))) return { allowed: false, reason: "Only standard HTTP(S) URLs without credentials are supported." };
  if (!host || BLOCKED_HOSTS.has(host) || /(?:^|\.)(?:localhost|local|internal|test)$/.test(host)) return { allowed: false, reason: "Local and internal addresses are blocked." };
  const octets = host.split(".");
  const ipv4 = octets.length === 4 && octets.every(x => /^\d{1,3}$/.test(x) && Number(x) <= 255);
  if (ipv4 && PRIVATE_V4.some(re => re.test(host))) return { allowed: false, reason: "Private or reserved IP addresses are blocked." };
  if (host.includes(":") && (host === "::" || host === "::1" || /^f[cd]/.test(host) || /^fe[89ab]/.test(host) || /^ff/.test(host) || /^2001:(?:db8|0|2):/.test(host) || host.startsWith("::ffff:"))) return { allowed: false, reason: "Private or reserved IPv6 addresses are blocked." };
  url.hash = "";
  return { allowed: true, url: url.toString() };
}
const TYPES = new Map([
  [".txt", ["text/plain"]], [".md", ["text/markdown", "text/plain"]], [".json", ["application/json"]],
  [".csv", ["text/csv", "text/plain"]], [".pdf", ["application/pdf"]], [".png", ["image/png"]],
  [".jpg", ["image/jpeg"]], [".jpeg", ["image/jpeg"]], [".webp", ["image/webp"]],
  [".docx", ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"]],
  [".xlsx", ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"]],
]);
export function validateWorkspaceUpload(file, maxBytes = 10 * 1024 * 1024) {
  if (!file || !Number.isSafeInteger(file.size) || file.size < 0 || file.size > maxBytes || maxBytes > 10 * 1024 * 1024) return { allowed: false, reason: "File exceeds the 10 MiB limit or has an invalid size." };
  const name = String(file.name || "");
  if (!name || name.length > 180 || name.startsWith(".") || /[\\/\u0000-\u001f\u007f:]/.test(name) || /secret|credential|private[-_]?key|^\.env/i.test(name)) return { allowed: false, reason: "This filename is not allowed." };
  const ext = name.slice(name.lastIndexOf(".")).toLowerCase();
  const mime = String(file.type || "").trim().toLowerCase();
  if (!TYPES.get(ext)?.includes(mime)) return { allowed: false, reason: "This file type is unsupported or its MIME type does not match." };
  return { allowed: true, name, mime, size: file.size };
}
