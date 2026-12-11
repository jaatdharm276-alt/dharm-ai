import { del, list, put } from "@vercel/blob";
import { randomUUID } from "node:crypto";
import { ensureWorkspaceSession, hasSameOrigin, verifyWorkspaceSession, workspacePrefix } from "../../../../lib/orion-workspace-session.mjs";
import { MAX_WORKSPACE_FILE_BYTES, MAX_WORKSPACE_FILES, MAX_WORKSPACE_TOTAL_BYTES, isWorkspacePath, validateWorkspaceUpload } from "../../../../lib/orion-workspace-security.mjs";

export const runtime = "nodejs";
export const maxDuration = 30;

function reply(data, status = 200, cookie = null) {
  const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  if (cookie) headers["Set-Cookie"] = cookie;
  return Response.json(data, { status, headers });
}

const MAX_MULTIPART_BODY_BYTES = MAX_WORKSPACE_FILE_BYTES + 256 * 1024;

async function readBoundedFormData(request) {
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_MULTIPART_BODY_BYTES) {
    const error = new Error("Upload request body is too large.");
    error.status = 413;
    throw error;
  }
  if (!request.body) {
    const error = new Error("Upload request body is missing.");
    error.status = 400;
    throw error;
  }
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_MULTIPART_BODY_BYTES) {
        await reader.cancel().catch(() => {});
        const error = new Error("Upload request body is too large.");
        error.status = 413;
        throw error;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new Request(request.url, {
    method: "POST",
    headers: request.headers,
    body,
  }).formData();
}

export async function GET(request) {
  const { session, cookie } = ensureWorkspaceSession(request);
  try {
    const result = await list({ prefix: workspacePrefix(session.id), access: "private", limit: MAX_WORKSPACE_FILES + 1 });
    const blobs = result.blobs || [];
    return reply({
      files: blobs.slice(0, MAX_WORKSPACE_FILES).map((item) => ({
        pathname: item.pathname, size: item.size, uploadedAt: item.uploadedAt,
      })),
      truncated: blobs.length > MAX_WORKSPACE_FILES,
      quota: { maxFiles: MAX_WORKSPACE_FILES, maxTotalBytes: MAX_WORKSPACE_TOTAL_BYTES, maxFileBytes: MAX_WORKSPACE_FILE_BYTES },
    }, 200, cookie);
  } catch {
    return reply({ error: "Cloud workspace is unavailable. Check private Blob configuration." }, 503, cookie);
  }
}

export async function POST(request) {
  if (!hasSameOrigin(request)) return reply({ error: "Cross-origin upload blocked." }, 403);
  const session = verifyWorkspaceSession(request);
  if (!session) return reply({ error: "Open the workspace first to create a session." }, 401);
  try {
    const form = await readBoundedFormData(request);
    const file = form.get("file");
    if (!(file instanceof File)) return reply({ error: "Choose a file to upload." }, 400);
    if (file.size < 1 || file.size > MAX_WORKSPACE_FILE_BYTES) return reply({ error: "File must be between 1 byte and 10 MB." }, 413);
    const bytes = Buffer.from(await file.arrayBuffer());
    const validation = validateWorkspaceUpload({ name: file.name, type: file.type, bytes });
    if (!validation.ok) return reply({ error: validation.error }, validation.status);

    // Enforce per-session storage limits before writing to private Blob storage.
    const current = await list({ prefix: workspacePrefix(session.id), access: "private", limit: MAX_WORKSPACE_FILES + 1 });
    const existing = current.blobs || [];
    if (existing.length >= MAX_WORKSPACE_FILES) return reply({ error: "Workspace file limit reached (100 files)." }, 413);
    const usedBytes = existing.reduce((sum, item) => sum + (Number(item.size) || 0), 0);
    if (usedBytes + file.size > MAX_WORKSPACE_TOTAL_BYTES) return reply({ error: "Workspace storage limit reached (50 MiB total)." }, 413);

    const pathname = workspacePrefix(session.id) + randomUUID() + "-" + validation.name;
    const blob = await put(pathname, bytes, { access: "private", addRandomSuffix: false, contentType: file.type, allowOverwrite: false });
    return reply({ file: { pathname: blob.pathname, size: file.size, uploadedAt: new Date().toISOString() } }, 201);
  } catch (error) {
    if (error?.status === 413 || error?.status === 400) {
      return reply({ error: error.message }, error.status);
    }
    return reply({ error: "Upload failed. Please try again." }, 500);
  }
}

export async function DELETE(request) {
  if (!hasSameOrigin(request)) return reply({ error: "Cross-origin delete blocked." }, 403);
  const session = verifyWorkspaceSession(request);
  if (!session) return reply({ error: "Workspace session missing." }, 401);

  let payload;
  try {
    const declaredLength = Number(request.headers.get("content-length") || 0);
    if (Number.isFinite(declaredLength) && declaredLength > 4096) {
      return reply({ error: "Delete request body is too large." }, 413);
    }
    payload = await request.json();
  } catch {
    return reply({ error: "Delete request must contain valid JSON." }, 400);
  }

  const pathname = payload && typeof payload === "object" && !Array.isArray(payload)
    ? payload.pathname
    : null;
  if (typeof pathname !== "string" || !isWorkspacePath(pathname, session.id)) {
    return reply({ error: "File not found in this workspace." }, 404);
  }

  try {
    await del(pathname, { access: "private" });
    return reply({ ok: true });
  } catch {
    return reply({ error: "Delete failed." }, 500);
  }
}
