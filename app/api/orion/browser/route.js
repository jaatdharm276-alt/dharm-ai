import { NextResponse } from "next/server";
import { Sandbox } from "@vercel/sandbox";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createUpstashRateLimiter } from "../../../../lib/orion-upstash-rate-limit.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const PROJECT_ID = "prj_QTxbT5Y989rlHCDQ983agzFmlv4K";
const TEAM_ID = "team_eSuRzIG74CO5xIFkCwlFDBBj";
const COOKIE_NAME = "orion_browser_session";
const COOKIE_MAX_AGE = 60 * 24 * 60 * 60;
const RUNTIME_DIR = "/vercel/orion-browser-runtime";
const WORKSPACE_DIR = "/vercel/orion-browser-workspace";
const SESSION_TIMEOUT_MS = 15 * 60 * 1000;
const SNAPSHOT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const IPV4_DENY_SUBNETS = [
  "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16",
  "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24",
  "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24",
  "224.0.0.0/4", "240.0.0.0/4",
];

const actionLimiter = createUpstashRateLimiter({
  limit: 90,
  windowMs: 60_000,
  prefix: "orion:remote-browser:actions",
});
// The shared free-tier budget is capped below the Hobby allowance: at most
// sixteen 15-minute single-vCPU session periods (four hours) per rolling 30 days.
const monthlySessionLimiter = createUpstashRateLimiter({
  limit: 16,
  windowMs: 30 * 24 * 60 * 60 * 1000,
  prefix: "orion:remote-browser:free-monthly-sessions",
});

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

function getSecret() {
  return process.env.ORION_BROWSER_SESSION_SECRET || process.env.GITHUB_APP_SESSION_SECRET || "";
}

function signSessionId(id) {
  return createHmac("sha256", getSecret()).update("orion-browser-session:" + id).digest("hex");
}

function createSessionToken() {
  if (getSecret().length < 32) throw new Error("ORION_BROWSER_SESSION_SECRET_MISSING");
  const id = randomBytes(24).toString("base64url");
  return id + "." + signSessionId(id);
}

function parseSessionToken(token) {
  if (getSecret().length < 32 || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2 || !/^[A-Za-z0-9_-]{32}$/.test(parts[0]) || !/^[a-f0-9]{64}$/.test(parts[1])) return null;
  const expected = Buffer.from(signSessionId(parts[0]), "hex");
  const actual = Buffer.from(parts[1], "hex");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  return parts[0];
}

function sandboxName(sessionId) {
  return "orion-browser-" + createHash("sha256").update(sessionId).digest("hex").slice(0, 30);
}

function workerSecret(sessionId) {
  return createHmac("sha256", getSecret()).update("orion-browser-worker:" + sessionId).digest("hex");
}

function cookieValue(request) {
  const header = request.headers.get("cookie") || "";
  const item = header.split(";").map(value => value.trim()).find(value => value.startsWith(COOKIE_NAME + "="));
  return item ? decodeURIComponent(item.slice(COOKIE_NAME.length + 1)) : "";
}

function setSessionCookie(response, token) {
  response.cookies.set(COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: COOKIE_MAX_AGE,
  });
}

function clearSessionCookie(response) {
  response.cookies.set(COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
}

function assertSameOrigin(request) {
  const origin = request.headers.get("origin");
  if (!origin) return;
  const requestOrigin = new URL(request.url).origin;
  if (origin !== requestOrigin) throw new Error("ORION_BROWSER_CROSS_ORIGIN_REQUEST");
}

async function monthlyAllowance() {
  const allowance = await monthlySessionLimiter.check("shared-hobby-team");
  if (allowance.unavailable) throw new Error("ORION_BROWSER_USAGE_LIMITER_UNAVAILABLE");
  if (!allowance.allowed) throw new Error("ORION_BROWSER_MONTHLY_QUOTA_REACHED");
}

async function bootstrapRuntime(sandbox) {
  const packageDir = RUNTIME_DIR;
  const setup = await sandbox.runCommand({
    cmd: "bash",
    args: ["-lc", [
      "set -e",
      "mkdir -p " + packageDir + " " + WORKSPACE_DIR,
      "if ! ldconfig -p 2>/dev/null | grep -q 'libnss3.so'; then apt-get update -qq && apt-get install -y -qq libnspr4 libnss3; fi",
      "if [ ! -f " + packageDir + "/node_modules/playwright-core/package.json ] || [ ! -f " + packageDir + "/node_modules/@sparticuz/chromium/package.json ]; then npm install --prefix " + packageDir + " --no-audit --no-fund --ignore-scripts playwright-core@1.65.2 @sparticuz/chromium@158.0.1; fi",
    ].join(" && ")],
    sudo: true,
    timeoutMs: 120_000,
  });
  if (setup.exitCode !== 0) throw new Error("ORION_BROWSER_RUNTIME_INSTALL_FAILED");

  const sourceRoot = process.cwd();
  const workerSource = await readFile(path.join(sourceRoot, "lib", "orion-remote-browser-worker.mjs"), "utf8");
  const policySource = await readFile(path.join(sourceRoot, "lib", "orion-remote-browser-policy.mjs"), "utf8");
  await sandbox.fs.mkDir(RUNTIME_DIR);
  await sandbox.fs.mkDir(WORKSPACE_DIR);
  await sandbox.fs.writeFile(path.join(RUNTIME_DIR, "orion-remote-browser-worker.mjs"), Buffer.from(workerSource));
  await sandbox.fs.writeFile(path.join(RUNTIME_DIR, "orion-remote-browser-policy.mjs"), Buffer.from(policySource));
}

function workerBaseUrl(sandbox) {
  const domain = sandbox.domain(3000);
  return domain.startsWith("http://") || domain.startsWith("https://") ? domain : "https://" + domain;
}

async function startWorker(sandbox, secret) {
  const launch = await sandbox.runCommand({
    cmd: "node",
    args: ["orion-remote-browser-worker.mjs"],
    cwd: RUNTIME_DIR,
    env: {
      ORION_WORKER_SECRET: secret,
      ORION_WORKER_PORT: "3000",
      ORION_BROWSER_WORKSPACE: WORKSPACE_DIR,
    },
    detached: true,
    timeoutMs: 10_000,
  });
  if (!launch) throw new Error("ORION_BROWSER_WORKER_START_FAILED");
}

async function ensureWorker(sandbox, secret) {
  const base = workerBaseUrl(sandbox);
  const health = async () => {
    try {
      const response = await fetch(base + "/health", {
        headers: { authorization: "Bearer " + secret },
        cache: "no-store",
        signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) return false;
      const data = await response.json();
      return data?.ok === true;
    } catch {
      return false;
    }
  };
  if (await health()) return base;

  await startWorker(sandbox, secret);
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (await health()) return base;
    await wait(500);
  }
  throw new Error("ORION_BROWSER_WORKER_NOT_READY");
}

async function getSessionSandbox(sessionId) {
  const name = sandboxName(sessionId);
  const secret = workerSecret(sessionId);
  const sandbox = await Sandbox.getOrCreate({
    name,
    projectId: PROJECT_ID,
    teamId: TEAM_ID,
    region: "bom1",
    ports: [3000],
    resources: { vcpus: 1 },
    timeout: SESSION_TIMEOUT_MS,
    persistent: true,
    snapshotExpiration: SNAPSHOT_TTL_MS,
    keepLastSnapshots: { count: 1, expiration: SNAPSHOT_TTL_MS },
    networkPolicy: {
      allow: { "*": [] },
      subnets: { deny: IPV4_DENY_SUBNETS },
    },
    onCreate: async created => {
      await monthlyAllowance();
      await bootstrapRuntime(created);
    },
    onResume: async () => {
      await monthlyAllowance();
    },
  });
  const base = await ensureWorker(sandbox, secret);
  return { sandbox, base, secret };
}

async function callWorker(base, secret, body) {
  const response = await fetch(base + "/action", {
    method: "POST",
    headers: {
      authorization: "Bearer " + secret,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(55_000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.ok) {
    const message = result?.error || "The remote browser operation failed.";
    throw new Error(message);
  }
  return result.result;
}

function jsonError(message, status = 500) {
  return NextResponse.json({ ok: false, error: message }, { status, headers: { "cache-control": "no-store" } });
}

function errorResponse(error) {
  const message = String(error?.message || "");
  if (message === "ORION_BROWSER_SESSION_SECRET_MISSING") return jsonError("Remote browser session security is not configured. Set ORION_BROWSER_SESSION_SECRET (32+ characters) in Vercel.", 503);
  if (message === "ORION_BROWSER_USAGE_LIMITER_UNAVAILABLE") return jsonError("The shared usage limiter is unavailable. Remote browser sessions are paused to protect the free usage budget.", 503);
  if (message === "ORION_BROWSER_MONTHLY_QUOTA_REACHED") return jsonError("The ORION remote browser has reached its shared monthly free-session limit. Try again after the quota resets.", 429);
  if (message === "ORION_BROWSER_CROSS_ORIGIN_REQUEST") return jsonError("Cross-origin API requests are blocked.", 403);
  if (message === "ORION_BROWSER_WORKER_NOT_READY") return jsonError("The isolated browser worker did not become ready. Retry starting the browser.", 503);
  if (message === "ORION_BROWSER_RUNTIME_INSTALL_FAILED" || message === "ORION_BROWSER_WORKER_START_FAILED") return jsonError("The isolated Chromium runtime could not be initialized. Check the Preview deployment logs.", 503);
  if (/Could not get credentials from OIDC context|OIDC is not set up|No OIDC token/i.test(message)) {
    return jsonError("Vercel Sandbox authentication is not available to this deployment. Confirm Vercel Project OIDC is enabled and redeploy Preview.", 503);
  }
  if (/rate|too many/i.test(message)) return jsonError("Too many remote browser actions. Wait a moment and try again.", 429);
  return jsonError(message || "Remote browser request failed.", 400);
}

export async function GET(request) {
  try {
    const sessionId = parseSessionToken(cookieValue(request));
    return NextResponse.json({ ok: true, sessionAvailable: Boolean(sessionId), maxFileBytes: 10 * 1024 * 1024, maxTabs: 8 });
  } catch {
    return jsonError("Could not read remote browser status.", 500);
  }
}

export async function POST(request) {
  try {
    assertSameOrigin(request);
    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > MAX_BODY_BYTES) return jsonError("The request is too large. Upload files in smaller chunks.", 413);
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) return jsonError("Invalid remote browser request.", 400);

    const action = String(body.action || "");
    const tokenFromCookie = cookieValue(request);
    let sessionId = parseSessionToken(tokenFromCookie);
    let newToken = null;
    if (!sessionId) {
      if (action !== "start") return jsonError("Start a remote browser session before using browser controls.", 401);
      newToken = createSessionToken();
      sessionId = parseSessionToken(newToken);
    }

    const rate = await actionLimiter.check(sessionId);
    if (rate.unavailable) return jsonError("The shared request limiter is unavailable. Remote browser actions are paused.", 503);
    if (!rate.allowed) return jsonError("Too many remote browser actions. Wait a minute and try again.", 429);

    const { sandbox, base, secret } = await getSessionSandbox(sessionId);
    const result = await callWorker(base, secret, body);

    if (action === "end") {
      await sandbox.stop().catch(() => {});
      const response = NextResponse.json({ ok: true, result, sessionAvailable: true }, { headers: { "cache-control": "no-store" } });
      if (newToken) setSessionCookie(response, newToken);
      return response;
    }

    const response = NextResponse.json({ ok: true, result, sessionAvailable: true }, { headers: { "cache-control": "no-store" } });
    if (newToken) setSessionCookie(response, newToken);
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(request) {
  try {
    assertSameOrigin(request);
    const sessionId = parseSessionToken(cookieValue(request));
    if (sessionId) {
      try {
        const sandbox = await Sandbox.get({ name: sandboxName(sessionId), projectId: PROJECT_ID, teamId: TEAM_ID, resume: false });
        const secret = workerSecret(sessionId);
        const base = workerBaseUrl(sandbox);
        await callWorker(base, secret, { action: "fileWipe", approved: true }).catch(() => {});
        await sandbox.stop().catch(() => {});
      } catch {
        // An expired sandbox has no remaining workspace session to clear.
      }
    }
    const response = NextResponse.json({ ok: true, sessionAvailable: false }, { headers: { "cache-control": "no-store" } });
    clearSessionCookie(response);
    return response;
  } catch (error) {
    return errorResponse(error);
  }
}
