import { POST as createAgentRun } from "../../../../../dharm/agent/route.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const MAX_RETRY_BODY_BYTES = 32 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request, context) {
  const params = await context?.params;
  const runId = typeof params?.runId === "string" ? params.runId : "";
  if (!UUID.test(runId)) {
    return Response.json({ error: "A valid Agent run ID is required." }, { status: 400 });
  }
  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return Response.json({ error: "Content-Type must be application/json." }, { status: 415 });
  }
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > MAX_RETRY_BODY_BYTES) {
    return Response.json({ error: "Retry request is too large." }, { status: 413 });
  }
  let raw;
  try { raw = await request.text(); } catch {
    return Response.json({ error: "Retry request body is unavailable." }, { status: 400 });
  }
  if (new TextEncoder().encode(raw).byteLength > MAX_RETRY_BODY_BYTES) {
    return Response.json({ error: "Retry request is too large." }, { status: 413 });
  }
  let body;
  try { body = JSON.parse(raw); } catch {
    return Response.json({ error: "Invalid JSON retry request." }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return Response.json({ error: "Invalid retry request." }, { status: 400 });
  }
  const url = new URL(request.url);
  url.pathname = "/api/v1/agents/runs";
  url.search = "";
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  headers.delete("transfer-encoding");
  headers.set("content-type", "application/json");
  return createAgentRun(new Request(url, {
    method: "POST",
    headers,
    body: JSON.stringify({ ...body, retryOfRunId: runId }),
  }));
}
