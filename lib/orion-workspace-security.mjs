export const MAX_WORKSPACE_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_WORKSPACE_FILES = 100;
export const MAX_WORKSPACE_TOTAL_BYTES = 50 * 1024 * 1024;

const ALLOWED = new Map([
  [".txt", ["text/plain"]], [".md", ["text/markdown", "text/plain"]],
  [".json", ["application/json"]], [".csv", ["text/csv", "text/plain"]],
  [".pdf", ["application/pdf"]], [".png", ["image/png"]],
  [".jpg", ["image/jpeg"]], [".jpeg", ["image/jpeg"]], [".webp", ["image/webp"]],
  [".docx", ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"]],
  [".xlsx", ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"]],
]);

export function cleanWorkspaceFilename(input) {
  const name = String(input || "").normalize("NFKC").trim();
  if (!name || name.length > 140 || name.startsWith(".") ||
      /[\\/\u0000-\u001f\u007f:]/.test(name) || /^\.env/i.test(name) ||
      name === "." || name === "..") return null;
  return name;
}

export function isWorkspacePath(pathname, sessionId) {
  if (typeof pathname !== "string" || typeof sessionId !== "string") return false;
  const prefix = "orion-workspaces/" + sessionId + "/";
  if (!pathname.startsWith(prefix) || pathname.length > 512) return false;
  const leaf = pathname.slice(prefix.length);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}-.{1,140}$/i.test(leaf) &&
    !/[\\/\u0000-\u001f\u007f]/.test(leaf);
}

function validSignature(bytes, extension) {
  if (extension === ".pdf") return bytes.subarray(0, 5).toString("ascii") === "%PDF-";
  if (extension === ".png") return bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if (extension === ".jpg" || extension === ".jpeg") return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (extension === ".webp") return bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP";
  if (extension === ".docx" || extension === ".xlsx") {
    if (bytes.subarray(0, 4).toString("ascii") !== "PK\u0003\u0004") return false;
    const zipText = bytes.toString("latin1");
    return zipText.includes("[Content_Types].xml") &&
      zipText.includes(extension === ".docx" ? "word/document.xml" : "xl/workbook.xml");
  }
  if (extension === ".json") {
    try { JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)); return true; }
    catch { return false; }
  }
  try { new TextDecoder("utf-8", { fatal: true }).decode(bytes); return true; }
  catch { return false; }
}

export function validateWorkspaceUpload({ name, type, bytes }) {
  const safeName = cleanWorkspaceFilename(name);
  if (!safeName) return { ok: false, status: 400, error: "This filename is not allowed." };
  const dot = safeName.lastIndexOf(".");
  const extension = dot >= 0 ? safeName.slice(dot).toLowerCase() : "";
  const accepted = ALLOWED.get(extension);
  if (!accepted || !accepted.includes(type)) return { ok: false, status: 415, error: "This file type is not allowed." };
  if (!Buffer.isBuffer(bytes) || bytes.length < 1 || bytes.length > MAX_WORKSPACE_FILE_BYTES)
    return { ok: false, status: 413, error: "File must be between 1 byte and 10 MB." };
  if (!validSignature(bytes, extension))
    return { ok: false, status: 415, error: "File content does not match its declared file type." };
  return { ok: true, name: safeName, extension };
}
