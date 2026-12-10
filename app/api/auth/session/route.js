import { NextResponse } from "next/server";
import { createPostgresRemoteBrowserStore } from "../../../../lib/orion-postgres-remote-browser-store.mjs";
import { getOrionDatabase } from "../../../../lib/orion-db.mjs";
import { hashAuthToken, readAuthToken } from "../../../../lib/orion-auth.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  try {
    const tokenHash = hashAuthToken(readAuthToken(request));
    if (!tokenHash) return NextResponse.json({ authenticated: false }, { headers: { "Cache-Control": "no-store" } });
    const store = createPostgresRemoteBrowserStore({ pool: getOrionDatabase() });
    const session = await store.readAuthSession(tokenHash);
    return NextResponse.json({ authenticated: Boolean(session), userId: session?.userId || null }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ authenticated: false, error: "Authentication service unavailable." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
