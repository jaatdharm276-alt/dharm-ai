import { NextResponse } from "next/server";
import { resolveOrionTenantIdentity } from "../../../../../lib/orion-auth-identity.mjs";
import { getOrionDatabase } from "../../../../../lib/orion-db.mjs";
import { createPostgresKnowledgeStore } from "../../../../../lib/dharm-knowledge-store.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_BODY_BYTES = 300_000;
function json(data, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}
async function context(request) {
  const identity = await resolveOrionTenantIdentity(request);
  if (!identity?.ok) return { response: json({ error: "Sign in with an active account to use DHARM Knowledge." }, 401) };
  return { identity, store: createPostgresKnowledgeStore({ pool: getOrionDatabase() }) };
}
export async function POST(request) {
  try {
    if (!(request.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
      return json({ error: "Content-Type must be application/json." }, 415);
    }
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) return json({ error: "Document payload is too large." }, 413);
    let body;
    try { body = JSON.parse(raw); } catch { return json({ error: "Invalid JSON." }, 400); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Invalid request body." }, 400);
    const ctx = await context(request);
    if (ctx.response) return ctx.response;
    if (!["owner", "admin"].includes(ctx.identity.role)) return json({ error: "Only tenant owners and admins can add knowledge documents." }, 403);
    const document = await ctx.store.ingestText(ctx.identity, {
      title: body.title, sourceName: body.sourceName, content: body.content, mimeType: body.mimeType,
    });
    return json({ document }, 201);
  } catch (error) {
    if (error instanceof TypeError || error instanceof RangeError) return json({ error: error.message }, 400);
    return json({ error: "DHARM Knowledge ingestion is temporarily unavailable." }, 503);
  }
}
export async function GET(request) {
  try {
    const ctx = await context(request);
    if (ctx.response) return ctx.response;
    const url = new URL(request.url);
    const query = url.searchParams.get("q") || "";
    const results = await ctx.store.search(ctx.identity, query, Number(url.searchParams.get("limit") || 6));
    return json({ results, count: results.length });
  } catch (error) {
    if (error instanceof TypeError || error instanceof RangeError) return json({ error: error.message }, 400);
    return json({ error: "DHARM Knowledge retrieval is temporarily unavailable." }, 503);
  }
}
