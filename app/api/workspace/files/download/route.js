import { get } from "@vercel/blob";
import { verifyWorkspaceSession, workspacePrefix } from "../../../../../lib/orion-workspace-session.mjs";
export const runtime = "nodejs";
export const maxDuration = 20;
export async function GET(request) {
  const session = verifyWorkspaceSession(request);
  if (!session) return Response.json({ error: "Workspace session missing." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const pathname = new URL(request.url).searchParams.get("pathname") || "";
  if (!pathname.startsWith(workspacePrefix(session.id)) || pathname.length > 512) return Response.json({ error: "File not found in this workspace." }, { status: 404 });
  try {
    const blob = await get(pathname, { access: "private" });
    if (!blob) return Response.json({ error: "File not found." }, { status: 404 });
    return new Response(blob.stream, { headers: {
      "Content-Type": blob.blob.contentType || "application/octet-stream",
      "Content-Disposition": "attachment", "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    }});
  } catch {
    return Response.json({ error: "Download failed." }, { status: 500 });
  }
}
