import { NextResponse } from "next/server";
import { executeDharmCode } from "../../../../lib/dharm-capabilities.mjs";
import { validateAgentToolArgs } from "../../../../lib/orion-agent-guardrails.mjs";
import { createUpstashRateLimiter, getClientIdentifier } from "../../../../lib/orion-rate-limit.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const codeRateLimiter = createUpstashRateLimiter({
  limit: 3,
  windowMs: 60_000,
  prefix: "dharm:code-workspace",
});

function json(payload, status = 200, headers = {}) {
  return NextResponse.json(payload, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers },
  });
}

export async function POST(request) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== new URL(request.url).origin) {
    return json({ error: "Same-origin request required." }, 403);
  }

  const rate = await codeRateLimiter.check(getClientIdentifier(request.headers));
  if (!rate.allowed) {
    return json({ error: "Code workspace rate limit reached. Try again shortly." }, 429, {
      "Retry-After": String(rate.retryAfterSeconds || 60),
    });
  }

  if (process.env.DHARM_ENABLE_CODE_EXECUTION !== "true") {
    return json({
      error: "Remote code execution is disabled by the server owner.",
      capability: "code_workspace",
      status: "disabled",
    }, 503);
  }

  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > 12_000) return json({ error: "Request body is too large." }, 413);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Request body must be valid JSON." }, 400);
  }

  let args;
  try {
    args = validateAgentToolArgs("run_code", body);
  } catch (error) {
    return json({ error: String(error?.message || "Invalid code request.") }, 400);
  }

  try {
    const result = await executeDharmCode(args, request.signal);
    if (result.status === "disabled") return json({ error: result.error, status: "disabled" }, 503);
    if (result.status === "unavailable") return json(result, 502);
    return json(result);
  } catch (error) {
    if (request.signal.aborted || error?.name === "AbortError") {
      return json({ error: "Execution was cancelled." }, 499);
    }
    return json({ error: String(error?.message || "Remote execution failed.").slice(0, 300) }, 502);
  }
}
