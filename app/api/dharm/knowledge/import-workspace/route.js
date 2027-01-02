import { get } from "@vercel/blob";
import { NextResponse } from "next/server";
import { resolveOrionTenantIdentity } from "../../../../../lib/orion-auth-identity.mjs";
import { getOrionDatabase } from "../../../../../lib/orion-db.mjs";
import { createPostgresKnowledgeStore } from "../../../../../lib/dharm-knowledge-store.mjs";
import { extractKnowledgeFile } from "../../../../../lib/dharm-document-extract.mjs";
import { extractScannedDocumentWithOcr } from "../../../../../lib/dharm-ocr.mjs";
import { hasSameOrigin, verifyWorkspaceSession } from "../../../../../lib/orion-workspace-session.mjs";
import { isWorkspacePath } from "../../../../../lib/orion-workspace-security.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;
const MAX_FILE_BYTES = 10 * 1024 * 1024;

function json(data, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

async function readBlobBounded(stream) {
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_FILE_BYTES) {
        await reader.cancel().catch(() => {});
        throw new RangeError("Workspace file exceeds the 10 MB import limit.");
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

function mimeFromName(name) {
  const extension = String(name).toLowerCase().split(".").pop();
  return ({
    txt: "text/plain",
    md: "text/markdown",
    pdf: "application/pdf",
    docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    tif: "image/tiff",
    tiff: "image/tiff",
  })[extension] || "application/octet-stream";
}

export async function POST(request) {
  if (!hasSameOrigin(request)) return json({ error: "Cross-origin import blocked." }, 403);
  const session = verifyWorkspaceSession(request);
  if (!session) return json({ error: "Open the private workspace first." }, 401);

  const identity = await resolveOrionTenantIdentity(request);
  if (!identity?.ok) return json({ error: "Sign in with an active DHARM AI account before importing files into Knowledge." }, 401);
  if (!["owner", "admin"].includes(identity.role)) {
    return json({ error: "Only tenant owners and admins can import Knowledge documents." }, 403);
  }

  let body;
  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 4096) return json({ error: "Import request is too large." }, 413);
    body = JSON.parse(raw);
  } catch {
    return json({ error: "A valid JSON import request is required." }, 400);
  }

  const pathname = body && typeof body === "object" && !Array.isArray(body) ? body.pathname : null;
  if (typeof pathname !== "string" || !isWorkspacePath(pathname, session.id)) {
    return json({ error: "File not found in this private workspace session." }, 404);
  }

  const sourceName = pathname.split("/").pop().slice(0, 255);
  const mimeType = mimeFromName(sourceName);
  if (mimeType === "application/octet-stream") {
    return json({ error: "This file format is not supported for DHARM Knowledge import." }, 415);
  }

  try {
    const blob = await get(pathname, { access: "private" });
    if (!blob) return json({ error: "Workspace file not found." }, 404);
    const buffer = await readBlobBounded(blob.stream);
    if (!buffer.length) return json({ error: "The selected file is empty." }, 400);

    let content;
    if (mimeType.startsWith("image/")) {
      content = await extractScannedDocumentWithOcr({ buffer, filename: sourceName, mimeType });
    } else {
      try {
        content = extractKnowledgeFile({ buffer, filename: sourceName, mimeType });
      } catch (error) {
        if (!/no selectable text/i.test(String(error?.message || ""))) throw error;
        content = await extractScannedDocumentWithOcr({ buffer, filename: sourceName, mimeType });
      }
    }

    const store = createPostgresKnowledgeStore({ pool: getOrionDatabase() });
    const document = await store.ingestText(identity, {
      title: sourceName.replace(/\.[^.]+$/, "").slice(0, 240) || sourceName,
      sourceName,
      content,
      mimeType,
    });
    return json({ imported: true, document }, 201);
  } catch (error) {
    if (error instanceof TypeError || error instanceof RangeError) return json({ error: error.message }, 400);
    return json({ error: "Workspace file could not be imported into DHARM Knowledge. Please retry or use a text-based PDF." }, 503);
  }
}
