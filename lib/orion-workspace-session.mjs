import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const COOKIE_NAME = "orion_workspace_session";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

function getSecret() {
  const value = process.env.BLOB_READ_WRITE_TOKEN;
  if (!value || value.length < 32) throw new Error("Private workspace storage is not configured.");
  return value;
}

function sign(value) {
  return createHmac("sha256", getSecret()).update(value).digest("base64url");
}

function readCookie(header, name) {
  for (const item of String(header || "").split(";")) {
    const index = item.indexOf("=");
    if (index > -1 && item.slice(0, index).trim() === name) return item.slice(index + 1).trim();
  }
  return "";
}

export function verifyWorkspaceSession(request, now = Date.now()) {
  const token = readCookie(request.headers.get("cookie"), COOKIE_NAME);
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [id, expiresText, signature] = parts;
  if (!/^[a-f0-9]{32}$/.test(id) || !/^\d{10,}$/.test(expiresText) || !/^[A-Za-z0-9_-]{40,}$/.test(signature)) return null;
  const expiresAt = Number(expiresText);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Math.floor(now / 1000)) return null;
  let expected;
  try { expected = Buffer.from(sign(id + "." + expiresText)); } catch { return null; }
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  return { id, expiresAt };
}

export function createWorkspaceSessionCookie(request, now = Date.now()) {
  const id = randomBytes(16).toString("hex");
  const expiresAt = Math.floor(now / 1000) + MAX_AGE_SECONDS;
  const value = id + "." + expiresAt;
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return COOKIE_NAME + "=" + value + "." + sign(value) + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" + MAX_AGE_SECONDS + secure;
}

export function ensureWorkspaceSession(request) {
  const current = verifyWorkspaceSession(request);
  if (current) return { session: current, cookie: null };
  const cookie = createWorkspaceSessionCookie(request);
  const session = verifyWorkspaceSession(new Request(request.url, { headers: { cookie: cookie.split(";")[0] } }));
  return { session, cookie };
}

export function workspacePrefix(id) {
  return "orion-workspaces/" + id + "/";
}

export function hasSameOrigin(request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try { return new URL(origin).origin === new URL(request.url).origin; } catch { return false; }
}
