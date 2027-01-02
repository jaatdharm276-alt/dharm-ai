import { del, put } from "@vercel/blob";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { resolveOrionTenantIdentity } from "../../../../../lib/orion-auth-identity.mjs";
import { getOrionDatabase } from "../../../../../lib/orion-db.mjs";
import { createPostgresKnowledgeStore } from "../../../../../lib/dharm-knowledge-store.mjs";
import { extractKnowledgeFile } from "../../../../../lib/dharm-document-extract.mjs";
import { extractScannedDocumentWithOcr } from "../../../../../lib/dharm-ocr.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;
const MAX_BODY_BYTES = 12 * 1024 * 1024;
function json(data, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}
async function context(request) {
  const identity = await resolveOrionTenantIdentity(request);
  if (!identity?.ok) {
    console.warn("DHARM Knowledge access denied:", {
      reason: String(identity?.reason || "active_tenant_membership_required").slice(0, 80),
    });
    return { response: json({ error: "Sign in with an active account to use DHARM Knowledge." }, 401) };
  }
  return { identity, store: createPostgresKnowledgeStore({ pool: getOrionDatabase() }) };
}
async function readBoundedFormData(request) {
  const maxBody = MAX_BODY_BYTES + 256 * 1024;
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > maxBody) return json({ error: "Upload request body is too large." }, 413);
  if (!request.body) return json({ error: "Upload request body is missing." }, 400);
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBody) {
        await reader.cancel().catch(() => {});
        return json({ error: "Upload request body is too large." }, 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
  return new Request(request.url, { method: "POST", headers: request.headers, body }).formData();
}
export async function POST(request) {
  let uploadedBlobPath = null;
  try {
    const ctx = await context(request);
    if (ctx.response) return ctx.response;
    if (!["owner", "admin"].includes(ctx.identity.role)) return json({ error: "Only tenant owners and admins can add knowledge documents." }, 403);
    const contentType = (request.headers.get("content-type") || "").toLowerCase();
    let title, sourceName, content, mimeType, sourceFileBuffer = null;
    if (contentType.includes("multipart/form-data")) {
      const form = await readBoundedFormData(request);
      if (form instanceof Response) return form;
      const file = form.get("file");
      if (!(file instanceof File)) return json({ error: "A document file is required." }, 400);
      if (file.size <= 0 || file.size > MAX_BODY_BYTES) return json({ error: "File must be between 1 byte and 12 MB." }, 413);
      sourceName = String(file.name || "uploaded-document").slice(0, 255);
      title = String(form.get("title") || sourceName).slice(0, 240);
      const extension = sourceName.toLowerCase().split(".").pop();
      const inferredTypes = {
        txt: "text/plain", md: "text/markdown", pdf: "application/pdf",
        docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", tif: "image/tiff", tiff: "image/tiff",
      };
      mimeType = inferredTypes[extension] || "application/octet-stream";
      sourceFileBuffer = Buffer.from(await file.arrayBuffer());
      if (mimeType.startsWith("image/")) {
        content = await extractScannedDocumentWithOcr({ buffer: sourceFileBuffer, filename: sourceName, mimeType });
      } else {
        try {
          content = extractKnowledgeFile({ buffer: sourceFileBuffer, filename: sourceName, mimeType });
        } catch (error) {
          if (!/no selectable text/i.test(String(error?.message || ""))) throw error;
          content = await extractScannedDocumentWithOcr({ buffer: sourceFileBuffer, filename: sourceName, mimeType });
        }
      }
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

    let sourceBlobSize = null;
    if (sourceFileBuffer) {
      const extension = sourceName.toLowerCase().split(".").pop().replace(/[^a-z0-9]/g, "").slice(0, 8) || "bin";
      const pathname = "dharm-ai/knowledge/" + ctx.identity.tenantId + "/" + randomUUID() + "." + extension;
      const blob = await put(pathname, sourceFileBuffer, {
        access: "private", addRandomSuffix: false, contentType: mimeType, allowOverwrite: false,
      });
      uploadedBlobPath = blob.pathname;
      sourceBlobSize = sourceFileBuffer.length;
    }
    const document = await ctx.store.ingestText(ctx.identity, {
      title, sourceName, content, mimeType,
      sourceBlobPath: uploadedBlobPath,
      sourceBlobSize,
    });
    return json({ document }, 201);
  } catch (error) {
    if (uploadedBlobPath) await del(uploadedBlobPath, { access: "private" }).catch(() => {});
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
    console.error("DHARM Knowledge retrieval unavailable:", {
      name: String(error?.name || "Error").slice(0, 40),
      code: String(error?.code || "KNOWLEDGE_RETRIEVAL_UNAVAILABLE").slice(0, 80),
      message: String(error?.message || "No diagnostic message").replace(/[\\r\\n]+/g, " ").slice(0, 180),
    });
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
    if (!result.deleted) return json({ error: "Document not found." }, 404);
    let storageCleanupPending = false;
    if (result.blobPath) {
      try { await del(result.blobPath, { access: "private" }); } catch { storageCleanupPending = true; }
    }
    return json({ deleted: true, id: result.id, storageCleanupPending });
  } catch (error) {
    if (error instanceof TypeError || error instanceof RangeError) return json({ error: error.message }, 400);
    return json({ error: "DHARM Knowledge deletion is temporarily unavailable." }, 503);
  }
}
