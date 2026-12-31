import { NextResponse } from "next/server";
import { resolveOrionTenantIdentity } from "../../../../../lib/orion-auth-identity.mjs";
import { getOrionDatabase } from "../../../../../lib/orion-db.mjs";
import { createPostgresKnowledgeStore } from "../../../../../lib/dharm-knowledge-store.mjs";
import { extractKnowledgeFile } from "../../../../../lib/dharm-document-extract.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_BODY_BYTES = 12 * 1024 * 1024;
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
    const contentType = (request.headers.get("content-type") || "").toLowerCase();
    let title, sourceName, content, mimeType;
    if (contentType.includes("multipart/form-data")) {
      const length = Number(request.headers.get("content-length") || 0);
      if (length > MAX_BODY_BYTES + 128_000) return json({ error: "File exceeds the 12 MB upload limit." }, 413);
      const form = await request.formData();
      const file = form.get("file");
      if (!file || typeof file.arrayBuffer !== "function") return json({ error: "A document file is required." }, 400);
      if (file.size <= 0 || file.size > MAX_BODY_BYTES) return json({ error: "File must be between 1 byte and 12 MB." }, 413);
      sourceName = String(file.name || "uploaded-document").slice(0, 255);
      title = String(form.get("title") || sourceName).slice(0, 240);
      const extension = sourceName.toLowerCase().split(".").pop();
      const inferredTypes = {
        txt: "text/plain",
        md: "text/markdown",
        pdf: "application/pdf",
        docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      };
      mimeType = file.type && file.type !== "application/octet-stream"
        ? file.type
        : (inferredTypes[extension] || "application/octet-stream");
      const buffer = Buffer.from(await file.arrayBuffer());
      content = extractKnowledgeFile({ buffer, filename: sourceName, mimeType });
    } else if (contentType.includes("application/json")) {
      const length = Number(request.headers.get("content-length") || 0);
      if (length > 300_000) return json({ error: "Document payload is too large." }, 413);
      const raw = await request.text();
      if (Buffer.byteLength(raw, "utf8") > 300_000) return json({ error: "Document payload is too large." }, 413);
      let body;
      try { body = JSON.parse(raw); } catch { return json({ error: "Invalid JSON." }, 400); }
      if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Invalid request body." }, 400);
      title = body.title;
      sourceName = body.sourceName;
      content = body.content;
      mimeType = body.mimeType || "text/plain";
    } else {
      return json({ error: "Use multipart/form-data for files or application/json for text." }, 415);
    }

    const ctx = await context(request);
    if (ctx.response) return ctx.response;
    if (!["owner", "admin"].includes(ctx.identity.role)) return json({ error: "Only tenant owners and admins can add knowledge documents." }, 403);
    const document = await ctx.store.ingestText(ctx.identity, { title, sourceName, content, mimeType });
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
    if (!query.trim()) {
      const documents = await ctx.store.listDocuments(ctx.identity, Number(url.searchParams.get("limit") || 50));
      return json({ documents, count: documents.length });
    }
    const results = await ctx.store.search(ctx.identity, query, Number(url.searchParams.get("limit") || 6));
    return json({ results, count: results.length });
  } catch (error) {
    if (error instanceof TypeError || error instanceof RangeError) return json({ error: error.message }, 400);
    return json({ error: "DHARM Knowledge retrieval is temporarily unavailable." }, 503);
  }
}

export async function DELETE(request) {
  try {
    const ctx = await context(request);
    if (ctx.response) return ctx.response;
    if (!["owner", "admin"].includes(ctx.identity.role)) return json({ error: "Only tenant owners and admins can delete knowledge documents." }, 403);
    const documentId = new URL(request.url).searchParams.get("id") || "";
    const result = await ctx.store.deleteDocument(ctx.identity, documentId);
    return result.deleted ? json(result) : json({ error: "Document not found." }, 404);
  } catch (error) {
    if (error instanceof TypeError || error instanceof RangeError) return json({ error: error.message }, 400);
    return json({ error: "DHARM Knowledge deletion is temporarily unavailable." }, 503);
  }
}
