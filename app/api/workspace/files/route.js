import { del, list, put } from "@vercel/blob";
import { randomUUID } from "node:crypto";
import { ensureWorkspaceSession, hasSameOrigin, verifyWorkspaceSession, workspacePrefix } from "../../../../lib/orion-workspace-session.mjs";

export const runtime = "nodejs";
export const maxDuration = 30;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const ALLOWED = new Map([
  [".txt", ["text/plain"]], [".md", ["text/markdown", "text/plain"]],
  [".json", ["application/json"]], [".csv", ["text/csv", "text/plain"]],
  [".pdf", ["application/pdf"]], [".png", ["image/png"]],
  [".jpg", ["image/jpeg"]], [".jpeg", ["image/jpeg"]], [".webp", ["image/webp"]],
  [".docx", ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"]],
  [".xlsx", ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"]],
]);

function reply(data, status = 200, cookie = null) {
  const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  if (cookie) headers["Set-Cookie"] = cookie;
  return Response.json(data, { status, headers });
}

function cleanName(input) {
  const name = String(input || "").normalize("NFKC").trim();
  if (!name || name.length > 140 || name.startsWith(".") || /[\\/\u0000-\u001f\u007f:]/.test(name) || /^\.env/i.test(name)) return null;
  return name;
}

function validSignature(bytes, extension) {
  if (extension === ".pdf") return bytes.subarray(0, 5).toString("ascii") === "%PDF-";
  if (extension === ".png") return bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if (extension === ".jpg" || extension === ".jpeg") return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (extension === ".webp") return bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP";
  if (extension === ".docx" || extension === ".xlsx") return bytes.subarray(0, 2).toString("ascii") === "PK";
  return true;
}

export async function GET(request) {
  const { session, cookie } = ensureWorkspaceSession(request);
  try {
    const result = await list({ prefix: workspacePrefix(session.id), access: "private", limit: 100 });
    return reply({ files: (result.blobs || []).map((item) => ({ pathname: item.pathname, url: item.url, size: item.size, uploadedAt: item.uploadedAt })) }, 200, cookie);
  } catch {
    return reply({ error: "Cloud workspace is unavailable. Check private Blob configuration." }, 503, cookie);
  }
}

export async function POST(request) {
  if (!hasSameOrigin(request)) return reply({ error: "Cross-origin upload blocked." }, 403);
  const session = verifyWorkspaceSession(request);
  if (!session) return reply({ error: "Open the workspace first to create a session." }, 401);
  try {
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return reply({ error: "Choose a file to upload." }, 400);
    if (file.size < 1 || file.size > MAX_FILE_BYTES) return reply({ error: "File must be between 1 byte and 10 MB." }, 413);
    const name = cleanName(file.name);
    if (!name) return reply({ error: "This filename is not allowed." }, 400);
    const extension = name.slice(name.lastIndexOf(".")).toLowerCase();
    const acceptedMimes = ALLOWED.get(extension);
    if (!acceptedMimes || !acceptedMimes.includes(file.type)) return reply({ error: "This file type is not allowed." }, 415);
    const bytes = Buffer.from(await file.arrayBuffer());
    if (!validSignature(bytes, extension)) return reply({ error: "File signature does not match its extension." }, 415);
    const pathname = workspacePrefix(session.id) + randomUUID() + "-" + name;
    const blob = await put(pathname, bytes, { access: "private", addRandomSuffix: false, contentType: file.type, allowOverwrite: false });
    return reply({ file: { pathname: blob.pathname, size: file.size, uploadedAt: new Date().toISOString() } }, 201);
  } catch {
    return reply({ error: "Upload failed. Please try again." }, 500);
  }
}

export async function DELETE(request) {
  if (!hasSameOrigin(request)) return reply({ error: "Cross-origin delete blocked." }, 403);
  const session = verifyWorkspaceSession(request);
  if (!session) return reply({ error: "Workspace session missing." }, 401);
  try {
    const { pathname } = await request.json();
    if (typeof pathname !== "string" || !pathname.startsWith(workspacePrefix(session.id)) || pathname.length > 512) return reply({ error: "File not found in this workspace." }, 404);
    await del(pathname, { access: "private" });
    return reply({ ok: true });
  } catch {
    return reply({ error: "Delete failed." }, 500);
  }
}
