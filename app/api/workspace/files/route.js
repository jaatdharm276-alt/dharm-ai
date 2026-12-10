import { del, list, put } from "@vercel/blob";
import { randomUUID } from "node:crypto";
import { ensureWorkspaceSession, hasSameOrigin, verifyWorkspaceSession, workspacePrefix } from "../../../../lib/orion-workspace-session.mjs";
export const runtime = "nodejs";
export const maxDuration = 30;
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MIME_BY_EXTENSION = new Map([
  [".txt", ["text/plain"]], [".md", ["text/markdown", "text/plain"]],
  [".json", ["application/json"]], [".csv", ["text/csv", "text/plain"]],
  [".pdf", ["application/pdf"]], [".png", ["image/png"]],
  [".jpg", ["image/jpeg"]], [".jpeg", ["image/jpeg"]], [".webp", ["image/webp"]],
  [".docx", ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"]],
  [".xlsx", ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"]],
]);
function json(data, status = 200, cookie = null) {
  const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  if (cookie) headers["Set-Cookie"] = cookie;
  return Response.json(data, { status, headers });
}
function safeFilename(value) {
  const name = String(value || "").normalize("NFKC");
  if (!name || name.length > 160 || name.startsWith(".") || /[\\/\u0000-\u001f\u007f:]/.test(name) ||
      /(?:^|[-_.])(secret|credentials?|private[-_]?key)(?:$|[-_.])/i.test(name) || /^\.env/i.test(name)) return null;
  return name;
}
function sniffFile(bytes, mime) {
  if (mime === "application/pdf") return bytes.subarray(0, 5).toString("a¶»§q«^