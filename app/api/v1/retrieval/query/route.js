import { GET as searchKnowledge } from "../../../dharm/knowledge/documents/route.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_REQUEST_BYTES = 16 * 1024;

export async function POST(request) {
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return Response.json({ error: "Content-Type must be application/json." }, { status: 415 });
  }
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > MAX_REQUEST_BYTES) {
    return Response.json({ error: "Retrieval request is too large." }, { status: 413 });
  }
  let bodyText;
  try { bodyText = await request.text(); } catch {
    return Response.json({ error: "Retrieval request body is unavailable." }, { status: 400 });
  }
  if (new TextEncoder().encode(bodyText).byteLength > MAX_REQUEST_BYTES) {
    return Response.json({ error: "Retrieval request is too large." }, { status: 413 });
  }
  let body;
  try { body = JSON.parse(bodyText); } catch {
    return Response.json({ error: "Invalid JSON request." }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json({ error: "Invalid retrieval request." }, { status: 400 });
  }
  const query = typeof body.query === "string" ? body.query.trim() : "";
  if (!query || query.length > 4000 || /[\u0000-\u001f\u007f]/.test(query)) {
    return Response.json({ error: "A valid retrieval query of at most 4000 characters is required." }, { status: 400 });
  }
  const limit = body.limit === undefined ? 6 : Number(body.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 10) {
    return Response.json({ error: "limit must be an integer from 1 to 10." }, { status: 400 });
  }
  const url = new URL(request.url);
  url.pathname = "/api/dharm/knowledge/documents";
  url.search = "";
  url.searchParams.set("q", query);
  url.searchParams.set("limit", String(limit));
  const delegatedHeaders = new Headers(request.headers);
  delegatedHeaders.delete("content-type");
  delegatedHeaders.delete("content-length");
  delegatedHeaders.delete("transfer-encoding");
  const delegatedRequest = new Request(url, { method: "GET", headers: delegatedHeaders });
  return searchKnowledge(delegatedRequest);
}
