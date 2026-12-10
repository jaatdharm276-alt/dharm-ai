import { NextResponse } from "next/server";
import { createPostgresRemoteBrowserStore } from "../../../../lib/orion-postgres-remote-browser-store.mjs";
import { getOrionDatabase } from "../../../../lib/orion-db.mjs";
import { clearAuthCookies, hashAuthToken, readAuthToken } from "../../../../lib/orion-auth.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request) {
  const origin = request.headers.get("origin");
  let validOrigin = false;
  try { validOrigin = Boolean(origin) && new URL(origin).origin === new URL(request.url).origin; } catch {}
  if (!validOrigin) {
    return NextResponse.json({ authenticated: false, error: "Same-origin request required." }, { status: 403 });
  }
  try {
    const tokenHash = hashAuthToken(readAuthToken(request));
    if (tokenHash) {
      const store = createPostgresRemoteBrowserStore({ pool: getOrionDatabase() });
      await store.revokeAuthSession(tokenHash);
    }
    const response = NextResponse.json({ authenticated: false, signedOut: true }, { headers: { "Cache-Control": "no-store" } });
    for (const value of clearAuthCookies(request)) response.headers.append("Set-Cookie", value);
    return response;
  } catch {
    return NextResponse.json({ authenticated: false, error: "Could not safely revoke this session." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
