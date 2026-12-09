import { NextResponse } from "next/server";
import { clearGitHubStateCookie, createInstallationCookie, createInstallationToken, isValidGitHubCallbackState, isValidGitHubInstallationId } from "../../../../lib/orion-github-app.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  const url = new URL(request.url);
  const origin = url.origin;

  try {
    const installationId = url.searchParams.get("installation_id");
    const state = url.searchParams.get("state");
    const setupAction = url.searchParams.get("setup_action");
    const stateCookie = request.cookies.get("orion_github_oauth_state")?.value;

    // Bind every callback to the signed cookie created by /connect.
    // setup_action alone is not proof of a browser-initiated ORION session.
    const validBrowserFlow = isValidGitHubCallbackState(state, stateCookie);

    if (!isValidGitHubInstallationId(installationId) || !validBrowserFlow) {
      const response = NextResponse.redirect(new URL("/agents?github=invalid_state", origin));
      response.headers.append("Set-Cookie", clearGitHubStateCookie());
      return response;
    }

    // This API call proves the installation belongs to this GitHub App.
    // Never issue a browser session based on installation_id alone.
    await createInstallationToken(installationId);
    const response = NextResponse.redirect(new URL("/agents?github=connected", origin));
    response.headers.append("Set-Cookie", createInstallationCookie(installationId));
    response.headers.append("Set-Cookie", clearGitHubStateCookie());
    return response;
  } catch (error) {
    // Keep credentials and tokens out of logs; record only the GitHub API failure metadata.
    console.error("[github-installation-verification]", {
      name: error?.name || "Error",
      status: Number.isInteger(error?.status) ? error.status : null,
      message: String(error?.message || "Unknown verification failure").slice(0, 240),
    });
    const response = NextResponse.redirect(new URL("/agents?github=configuration_error", origin));
    try {
      response.headers.append("Set-Cookie", clearGitHubStateCookie());
    } catch {
      // Keep the safe failure redirect even when configuration is incomplete.
    }
    return response;
  }
}
