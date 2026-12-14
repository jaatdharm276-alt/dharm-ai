import { NextResponse } from "next/server";
import { resolveOrionTenantIdentity } from "../../../lib/orion-auth-identity.mjs";
import { getOrionDatabase } from "../../../lib/orion-db.mjs";
import { createPostgresMemoryStore } from "../../../lib/orion-postgres-memory-store.mjs";
import { normalizeMemories, MAX_MEMORY_BACKUP_BYTES } from "../../../lib/orion-memory.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function json(data, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}
async function context(request) {
  const identity = await resolveOrionTenantIdentity(request);
  if (!identity?.ok) return { response: json({ error: "Sign in with an active ORION account to use account memory." }, 401) };
  return { identity, store: createPostgresMemoryStore({ pool: getOrionDatabase() }) };
}
export async function GET(request) {
  try {
    const ctx = await context(request);
    if (ctx.response) return ctx.response;
    const [sync, memories] = await Promise.all([
      ctx.store.getSyncState(ctx.identity),
      ctx.store.listMemories(ctx.identity),
    ]);
    return json({ authenticated: true, syncEnabled: sync.enabled === true, memories });
  } catch {
    return json({ error: "Account memory storage is unavailable. Local memory remains unchanged." }, 503);
  }
}
export async function PUT(request) {
  try {
    const contentType = request.headers.get("content-type") || "";
    if (!contentType.toLowerCase().includes("application/json")) return json({ error: "Content-Type must be application/json." }, 415);
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_MEMORY_BACKUP_BYTES) return json({ error: "Memory payload is too large." }, 413);
    let body;
    try { body = JSON.parse(raw); } catch { return json({ error: "Invalid JSON." }, 400); }
    if (!body || typeof body !== "object" || Array.isArray(body) || typeof body.enabled !== "boolean" || !Array.isArray(body.memories || [])) {
      return json({ error: "Provide an explicit enabled choice and a memory array." }, 400);
    }
    const ctx = await context(request);
    if (ctx.response) return ctx.response;
    const result = await ctx.store.setSyncAndReplace(ctx.identity, {
      enabled: body.enabled,
      memories: body.enabled ? normalizeMemories(body.memories) : [],
    });
    return json(result);
  } catch {
    return json({ error: "Account memory could not be saved. No local memories were deleted." }, 503);
  }
}
