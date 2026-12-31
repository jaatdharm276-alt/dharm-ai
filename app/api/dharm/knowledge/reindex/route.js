import { NextResponse } from "next/server";
import { resolveOrionTenantIdentity } from "../../../../../lib/orion-auth-identity.mjs";
import { getOrionDatabase } from "../../../../../lib/orion-db.mjs";
import { createPostgresKnowledgeStore } from "../../../../../lib/dharm-knowledge-store.mjs";
import { getDharmEmbeddingReadiness } from "../../../../../lib/dharm-embeddings.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(request) {
  try {
    const identity = await resolveOrionTenantIdentity(request);
    if (!identity?.ok) return NextResponse.json({ error: "Sign in with an active account to reindex knowledge." }, { status: 401 });
    if (!["owner", "admin"].includes(identity.role)) {
      return NextResponse.json({ error: "Only tenant owners and admins can reindex knowledge." }, { status: 403 });
    }
    const readiness = getDharmEmbeddingReadiness();
    if (!readiness.configured) {
      return NextResponse.json({ error: "Semantic embeddings are not configured.", semantic: { configured: false } }, { status: 503 });
    }
    let body = {};
    try { body = await request.json(); } catch {}
    const limit = Number.isInteger(body?.limit) ? Math.min(body.limit, 20) : 20;
    const store = createPostgresKnowledgeStore({ pool: getOrionDatabase() });
    const result = await store.backfillEmbeddings(identity, limit);
    return NextResponse.json({ ...result, semantic: { configured: true, dimensions: readiness.dimensions } }, {
      headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
    });
  } catch {
    return NextResponse.json({ error: "DHARM Knowledge reindexing is temporarily unavailable." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
