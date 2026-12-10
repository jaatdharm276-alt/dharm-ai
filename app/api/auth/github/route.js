import { NextResponse } from "next/server";
import { createGitHubLoginRedirect } from "../../../../lib/orion-auth.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  try {
    const result = createGitHubLoginRedirect(request);
    const response = NextResponse.redirect(result.url);
    response.headers.append("Set-Cookie", result.stateCookie);
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch {
    return NextResponse.json({ authenticated: false, error: "Login is not configured on this deployment." }, { status: 503 });
  }
}
