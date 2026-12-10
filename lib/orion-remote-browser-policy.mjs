import { isIP } from "node:net";

const MAX_URL_LENGTH = 2048;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MIME_BY_EXTENSION = new Map([
  [".txt", ["text/plain"]],
  [".md", ["text/markdown", "text/plain"]],
  [".json", ["application/json"]],
  [".csv", ["text/csv", "text/plain"]],
  [".pdf", ["application/pdf"]],
  [".png", ["image/png"]],
  [".jpg", ["image/jpeg"]],
  [".jpeg", ["image/jpeg"]],
  [".webp", ["image/webp"]],
  [".docx", ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"]],
  [".xlsx", ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"]],
]);
const IPV4_BLOCKS = [
  [[0,0,0,0], 8], [[10,0,0,0], 8], [[100,64,0,0], 10], [[127,0,0,0], 8],
  [[169,254,0,0], 16], [[172,16,0,0], 12], [[192,0,0,0], 24], [[192,0,2,0], 24],
  [[192,88,99,0], 24], [[192,168,0,0], 16], [[198,18,0,0], 15], [[198,51,100,0], 24],
  [[203,0,113,0], 24], [[224,0,0,0], 4], [[240,0,0,0], 4],
];

function ipv4ToBigInt(address) {
  const pieces = address.split(".");
  if (pieces.length !== 4 || pieces.some(part => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return null;
  return pieces.reduce((value, part) => (value << 8n) | BigInt(Number(part)), 0n);
}

function rangeContains(address, network, prefix) {
  const bits = 32n;
  const shift = bits - BigInt(prefix);
  const ipValue = ipv4ToBigInt(address);
  const networkValue = ipv4ToBigInt(network.join("."));
  if (ipValue === null || networkValue === null) return false;
  return (ipValue >> shift) === (networkValue >> shift);
}

export function isBlockedRemoteIp(address) {
  const version = isIP(String(address || "").replace(/^\[|\]$/g, ""));
  const ip = String(address || "").replace(/^\[|\]$/g, "").toLowerCase();
  if (version === 6) return true; // IPv6 is deliberately disabled; proxy DNS pins public IPv4 only.
  if (version !== 4) return false;
  return IPV4_BLOCKS.some(([network, prefix]) => rangeContains(ip, network, prefix));
}

export function validateRemoteBrowserUrl(value) {
  const raw = String(value ?? "").trim();
  if (!raw || raw.length > MAX_URL_LENGTH) return { allowed: false, reason: "URL is missing or too long." };
  let url;
  try { url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(raw) ? raw : "https://" + raw); }
  catch { return { allowed: false, reason: "Enter a valid absolute website URL." }; }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (url.protocol !== "http:" && url.protocol !== "https:") return { allowed: false, reason: "Only HTTP and HTTPS websites are supported." };
  if (url.username || url.password) return { allowed: false, reason: "URLs containing embedded credentials are blocked." };
  if (url.port && !["80", "443"].includes(url.port)) return { allowed: false, reason: "Only standard web ports 80 and 443 are supported." };
  if (!host || /(?:^|\.)(?:localhost|local|internal|test|invalid|example|home\.arpa)$/.test(host) ||
      host === "metadata.google" || host === "metadata.google.internal") {
    return { allowed: false, reason: "Local, reserved and cloud metadata hosts are blocked." };
  }
  if (isIP(host) && isBlockedRemoteIp(host)) return { allowed: false, reason: "Private, reserved and IPv6 address literals are blocked." };
  url.hash = "";
  return { allowed: true, url: url.toString(), origin: url.origin, hostname: host };
}

export function validateRemoteBrowserRedirect(fromUrl, toUrl) {
  const from = validateRemoteBrowserUrl(fromUrl);
  const to = validateRemoteBrowserUrl(toUrl);
  if (!from.allowed || !to.allowed) return { allowed: false, reason: to.reason || from.reason };
  if (from.origin !== to.origin) return { allowed: false, reason: "Cross-site redirects require your approval before continuing.", redirectUrl: to.url };
  return { allowed: true, url: to.url };
}

export function validateRemoteWorkspaceFile({ name, mimeType, sizeBytes } = {}) {
  const fileName = String(name || "");
  const mime = String(mimeType || "").trim().toLowerCase();
  if (!fileName || fileName.length > 128 || fileName.startsWith(".") ||
      /[\\/\u0000-\u001f\u007f:]/.test(fileName) || fileName === "." || fileName === ".." ||
      fileName.includes("..") || /secret|credential|private[-_]?key|^\.env/i.test(fileName)) {
    return { allowed: false, reason: "This file name is not allowed." };
  }
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 0 || sizeBytes > MAX_FILE_BYTES) {
    return { allowed: false, reason: "Each file must be between 0 and 10 MiB." };
  }
  const extension = fileName.slice(fileName.lastIndexOf(".")).toLowerCase();
  if (!MIME_BY_EXTENSION.get(extension)?.includes(mime)) return { allowed: false, reason: "File type is unsupported or its MIME type does not match the extension." };
  return { allowed: true, name: fileName, extension, mimeType: mime, sizeBytes };
}

export function hasAllowedFileSignature(buffer, extension) {
  const data = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
  if (extension === ".pdf") return data.subarray(0, 5).toString("ascii") === "%PDF-";
  if (extension === ".png") return data.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if (extension === ".jpg" || extension === ".jpeg") return data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff;
  if (extension === ".webp") return data.length >= 12 && data.subarray(0,4).toString("ascii") === "RIFF" && data.subarray(8,12).toString("ascii") === "WEBP";
  if (extension === ".docx" || extension === ".xlsx") return data.length >= 4 && data[0] === 0x50 && data[1] === 0x4b && data[2] === 0x03 && data[3] === 0x04;
  if ([".txt", ".md", ".json", ".csv"].includes(extension)) {
    if (data.includes(0)) return false;
    const decoded = new TextDecoder("utf-8", { fatal: true });
    try { decoded.decode(data); return true; } catch { return false; }
  }
  return false;
}

export const REMOTE_WORKSPACE_LIMITS = Object.freeze({
  maxFileBytes: MAX_FILE_BYTES,
  maxFiles: 20,
  maxWorkspaceBytes: 100 * 1024 * 1024,
  maxTabs: 8,
  maxTabsText: 12000,
});
