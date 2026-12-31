import { get } from "@vercel/blob";
import { resolveOrionTenantIdentity } from "../../../../../lib/orion-auth-identity.mjs";
import { getOrionDatabase } from "../../../../../lib/orion-db.mjs";
import { createPostgresKnowledgeStore } from "../../../../../lib/dharm-knowledge-store.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 20;

export async function GET(request) {
  try {
    const identity = await resolveOrionTenantIdentity(request);
    if (!identity?.ok) return Response.json({ error: "Sign in with an active account to download knowledge documents." }, { status: 401 });
    const id = new URL(request.url).searchParams.get("id") || "";
    const store = createPostgresKnowledgeStore({ pool: getOrionDatabase() });
    const document = await store.getDocumentDownload(identity, id);
    if (!document?.blobPath) return Response.json({ error: "Original source file is not available." }, { status: 404 });
    const blob = await get(document.blobPath, { access: "private" });
    if (!blob) return Response.json({ error: "Original source file was not found." }, { status: 404 });
    const filename = String(document.sourceName || "knowledge-document").replace(/[\r\n"\\]/g, "_").slice(0, 180);
    return new Response(blob.stream, {
      headers: {
        "Content-Type": document.mimeType || "application/octet-stream",
        "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent(filename),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return Response.json({ error: "DHARM Knowledge download is temporarily unavailable." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
