import test from "node:test";
import assert from "node:assert/strict";
import {
  createGitHubLoginRedirect, verifyGitHubLoginState, hashAuthToken,
  createAuthSessionCookie, readAuthToken, clearAuthCookies,
} from "../lib/orion-auth.mjs";

const keys = [
  "ORION_GITHUB_OAUTH_CLIENT_ID", "ORION_GITHUB_OAUTH_CLIENT_SECRET",
  "ORION_GITHUB_OAUTH_REDIRECT_URI", "ORION_AUTH_SESSION_SECRET",
];
const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
test.before(() => {
  process.env.ORION_GITHUB_OAUTH_CLIENT_ID = "test-client-id";
  process.env.ORION_GITHUB_OAUTH_CLIENT_SECRET = "test-client-secret";
  process.env.ORION_GITHUB_OAUTH_REDIRECT_URI = "https://orion.example/api/auth/github/callback";
  process.env.ORION_AUTH_SESSION_SECRET = "a".repeat(48);
});
test.after(() => {
  for (const key of keys) {
    if (previous[key] === undefined) delete process.env[key];
    else process.env[key] = previous[key];
  }
});

test("GitHub login redirect creates a random state and exact callback", () => {
  const request = new Request("https://orion.example/api/auth/github");
  const result = createGitHubLoginRedirect(request);
  const target = new URL(result.url);
  assert.equal(target.origin, "https://github.com");
  assert.equal(target.pathname, "/login/oauth/authorize");
  assert.equal(target.searchParams.get("client_id"), "test-client-id");
  assert.equal(target.searchParams.get("redirect_uri"), "https://orion.example/api/auth/github/callback");
  assert.equal(target.searchParams.get("state")?.length, 43);
  assert.match(result.stateCookie, /HttpOnly/);
  assert.match(result.stateCookie, /Secure/);
});

test("OAuth state is bound to the signed short-lived browser cookie", () => {
  const result = createGitHubLoginRedirect(new Request("https://orion.example/api/auth/github"));
  const cookie = result.stateCookie.split(";")[0];
  const request = new Request("https://orion.example/api/auth/github/callback", { headers: { cookie } });
  const state = new URL(result.url).searchParams.get("state");
  assert.equal(verifyGitHubLoginState(request, state), true);
  assert.equal(verifyGitHubLoginState(request, "attacker-state"), false);
  const noCookie = new Request("https://orion.example/api/auth/github/callback");
  assert.equal(verifyGitHubLoginState(noCookie, state), false);
});

test("database session cookie is HttpOnly, secure and available across app API routes", () => {
  const result = createAuthSessionCookie(new Request("https://orion.example/api/auth/github/callback"));
  assert.match(result.cookie, /Path=\//);
  assert.match(result.cookie, /HttpOnly/);
  assert.match(result.cookie, /Secure/);
  assert.equal(hashAuthToken(result.token), result.tokenHash);
  assert.equal(result.tokenHash.length, 64);
  const request = new Request("https://orion.example/api/agent", { headers: { cookie: result.cookie.split(";")[0] } });
  assert.equal(readAuthToken(request), result.token);
  assert.equal(clearAuthCookies(new Request("https://orion.example")).some(value => value.includes("Path=/;")), true);
});

test("OAuth config fails closed when any credential is missing", () => {
  const saved = process.env.ORION_GITHUB_OAUTH_CLIENT_SECRET;
  delete process.env.ORION_GITHUB_OAUTH_CLIENT_SECRET;
  assert.throws(() => createGitHubLoginRedirect(new Request("https://orion.example/api/auth/github")), /not configured/);
  process.env.ORION_GITHUB_OAUTH_CLIENT_SECRET = saved;
});
