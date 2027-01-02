import { GET as getRunStatus } from "../../../../dharm/agent/runs/route.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request, context) {
  const params = await context?.params;
  const runId = typeof params?.runId === "string" ? params.runId : "";
  const url = new URL(request.url);
  url.searchParams.set("runId", runId);
  return getRunStatus(new Request(url, { method: "GET", headers: request.headers }));
}
