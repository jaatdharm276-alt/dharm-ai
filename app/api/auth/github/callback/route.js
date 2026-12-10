import { NextResponse } from "next/server";
import { createPostgresRemoteBrowserStore } from "../../../../../lib/orion-postgres-remote-browser-store.mjs";
import { getOrionDatabase } from "../../../../../lib/orion-db.mjs";
import { createAuthSessionCookie, exchangeGitHubCode, fetchGitHubIdentity, verifyGitHubLoginState } from "../../../../../lib/orion-auth.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  let safeRedirect;
  try {
    const configuredOrigin = new URL(process.env.ORION_GITHUB_OAUTH_REDIRECT_URI).origin;
    safeRedirect = new URL("/?login=failed", configuredOrigin);
  } catch {
    return NextResponse.json({ authenticated: false, error: "OAuth callback is not configured." }, { status: 503 });
  }
  try {
    const url = new URL(request.url);
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (!code || code.length > 2048 || !verifyGitHubLoginState(request, state)) {
      const response = NextResponse.redirect(safeRedirect);
      response.headers.append("Set-Cookie", "orion_login_state=; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=0" + (safeRedirect.protocol === "https:" ? "; Secure" : ""));
      return response;
    }

    const accessToken = await exchangeGitHubCode(code);
    const identity = await fetchGitHubIdentity(accessToken);
    const store = createPostgresRemoteBrowserStore({ pool: getOrionDatabase() });
    const principal = await store.provisionGitHubIdentity({
      githubUserId: identity.id,
      displayName: identity.displayName,
      ownerGitHubUserId: process.env.ORION_BOOTSTRAP_GITHUB_USER_ID,
    });
    if (!principal) throw new Error("This account is disabled or has no active workspace membership.");

    const session = createAuthSessionCookie(request);
    await store.createAuthSession({ userId: principal.userId, tokenHash: session.tokenHash, expiresAt: session.expiresAt });
    const response = NextResponse.redirect(new URL("/?login=success", safeRedirect.origin));
    response.headers.append("Set-Cookie", session.cookie);
    response.headers.append("Set-Cookie", "orion_login_state=; Path=/api/auth; HttpOnly; SameSite=Lax; Max-Age=0" + (url.protocol === "https:" ? "; Secure" : ""));
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch (error) {
    console.error("[orion-login]", { name: error?.name || "Error", message: String(error?.message || "Login failed").slice(0, 180) });
    return NextResponse.redirect(safeRedirect);
  }
}
