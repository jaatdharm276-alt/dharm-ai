import { get } from "@vercel/blob";
import { verifyWorkspaceSession } from "../../../../../lib/orion-workspace-session.mjs";
import { isWorkspacePath } from "../../../../../lib/orion-workspace-security.mjs";

export const runtime = "nodejs";
export const maxDuration = 20;

function reply(data, status) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
}

export async function GET(request) {
  const session = verifyWorkspaceSession(request);
  if (!session) return reply({ error: "Workspace session missing." }, 401);
  const pathname = new URL(request.url).searchParams.get("pathname") || "";
  if (!isWorkspacePath(pathname, session.id)) return reply({ error: "File not found in this workspace." }, 404);
  try {
    const blob = await get(pathname, { access: "private" });
    if (!blob) return reply({ error: "File not found." }, 404);
    return new Response(blob.stream, { headers: {
      "Content-Type": blob.blob.contentType || "application/octet-stream",
      "Content-Disposition": "attachment",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    }});
  } catch {
    return reply({ error: "Download failed." }, 500);
  }
}
