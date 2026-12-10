import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const STATE_COOKIE = "orion_login_state";
const SESSION_COOKIE = "orion_auth_session";
const STATE_TTL_MS = 10 * 60 * 1000;
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

function config() {
  const clientId = process.env.ORION_GITHUB_OAUTH_CLIENT_ID?.trim();
  const clientSecret = process.env.ORION_GITHUB_OAUTH_CLIENT_SECRET;
  const sessionSecret = process.env.ORION_AUTH_SESSION_SECRET;
  const redirectUri = process.env.ORION_GITHUB_OAUTH_REDIRECT_URI?.trim();
  if (!clientId || !clientSecret || !redirectUri || !sessionSecret || sessionSecret.length < 32) {
    throw new Error("GitHub OAuth is not configured. Set ORION_GITHUB_OAUTH_CLIENT_ID, ORION_GITHUB_OAUTH_CLIENT_SECRET, ORION_GITHUB_OAUTH_REDIRECT_URI and a 32+ character ORION_AUTH_SESSION_SECRET.");
  }
  const redirect = new URL(redirectUri);
  if (redirect.protocol !== "https:" && process.env.NODE_ENV === "production") {
    throw new Error("The production OAuth callback URL must use HTTPS.");
  }
  return { clientId, clientSecret, sessionSecret, redirectUri: redirect.toString() };
}
function requestCookie(request, name) {
  const frameworkValue = request.cookies?.get?.(name)?.value;
  if (frameworkValue) return frameworkValue;
  for (const part of String(request.headers.get("cookie") || "").split(";")) {
    const index = part.indexOf("=");
    if (index > 0 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return null;
}
function sign(value, secret) {
  return createHmac("sha256", secret).update(value).digest("base64url");
}
function encode(payload, secret) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return body + "." + sign(body, secret);
}
function decode(value, secret) {
  if (typeof value !== "string" || value.length > 4096) return null;
  const parts = value.split(".");
  if (parts.length !== 2) return null;
  const [body, signature] = parts;
  const expected = Buffer.from(sign(body, secret));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!payload || !Number.isFinite(payload.exp) || payload.exp <= Date.now()) return null;
    return payload;
  } catch { return null; }
}
function cookie(name, value, maxAge, secure, path = "/api/auth") {
  return name + "=" + value + "; Path=" + path + "; HttpOnly; SameSite=Lax; Max-Age=" + maxAge + (secure ? "; Secure" : "");
}
function isSecureRequest(request) {
  return new URL(request.url).protocol === "https:";
}
export function createGitHubLoginRedirect(request) {
  const { clientId, redirectUri, sessionSecret } = config();
  const state = randomBytes(32).toString("base64url");
  const exp = Date.now() + STATE_TTL_MS;
  const stateCookie = cookie(STATE_COOKIE, encode({ state, exp }, sessionSecret), Math.floor(STATE_TTL_MS / 1000), isSecureRequest(request));
  const target = new URL("https://github.com/login/oauth/authorize");
  target.searchParams.set("client_id", clientId);
  target.searchParams.set("redirect_uri", redirectUri);
  target.searchParams.set("scope", "read:user");
  target.searchParams.set("state", state);
  return { url: target.toString(), stateCookie };
}
export function verifyGitHubLoginState(request, state) {
  const { sessionSecret } = config();
  const payload = decode(requestCookie(request, STATE_COOKIE), sessionSecret);
  if (!payload?.state || typeof state !== "string") return false;
  const expected = Buffer.from(payload.state);
  const actual = Buffer.from(state);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
export async function exchangeGitHubCode(code) {
  const { clientId, clientSecret, redirectUri } = config();
  const response = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirectUri }),
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || typeof data.access_token !== "string" || data.error) {
    throw new Error("GitHub OAuth code exchange failed.");
  }
  return data.access_token;
}
export async function fetchGitHubIdentity(accessToken) {
  const response = await fetch("https://api.github.com/user", {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !Number.isSafeInteger(data.id) || data.id <= 0) {
    throw new Error("GitHub did not return a verified user identity.");
  }
  return { id: String(data.id), displayName: typeof data.name === "string" && data.name.trim() ? data.name.trim() : String(data.login || "ORION user") };
}
export function hashAuthToken(token) {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{40,100}$/.test(token)) return null;
  return createHash("sha256").update(token).digest("hex");
}
export function createAuthSessionCookie(request) {
  const { sessionSecret } = config();
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashAuthToken(token), cookie: cookie(SESSION_COOKIE, token, Math.floor(SESSION_TTL_MS / 1000), isSecureRequest(request), "/"), expiresAt: Date.now() + SESSION_TTL_MS };
}
export function readAuthToken(request) {
  return requestCookie(request, SESSION_COOKIE);
}
export function clearAuthCookies(request) {
  const secure = isSecureRequest(request) ? "; Secure" : "";
  return [
    `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`,
    `${STATE_COOKIE}=; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=0${secure}`,
  ];
}
export function authCookieNames() {
  return { session: SESSION_COOKIE, state: STATE_COOKIE };
}
