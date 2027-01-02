import { NextResponse } from "next/server";
import { resolveDharmRequestContext } from "../../../../../../../lib/dharm-request-context.mjs";
import { createPostgresAgentRunStore } from "../../../../../../../lib/dharm-agent-run-store.mjs";
import { getOrionDatabase } from "../../../../../../../lib/orion-db.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request, context) {
  const params = await context?.params;
  const runId = typeof params?.runId === "string" ? params.runId : "";
  if (!UUID.test(runId)) {
    return NextResponse.json({ error: "A valid Agent run ID is required." }, {
      status: 400,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const requestContext = await resolveDharmRequestContext(request, "agent");
  if (!requestContext.ok) {
    return NextResponse.json({ error: "Authenticated active tenant membership is required." }, {
      status: 401,
      headers: { "Cache-Control": "no-store" },
    });
  }

  try {
    const store = createPostgresAgentRunStore({ pool: getOrionDatabase() });
    const cancelled = await store.transitionRun(
      requestContext.identity,
      runId,
      "cancelled",
      "User requested task cancellation",
      null,
    );
    if (!cancelled.ok) {
      const status = cancelled.reason === "run_not_found" ? 404
        : cancelled.reason === "task_already_terminal" ? 409
        : cancelled.reason === "invalid_transition" ? 409
        : 503;
      return NextResponse.json({
        error: status === 404 ? "Agent run was not found."
          : status === 409 ? "Agent run is already terminal or cannot be cancelled."
          : "Agent run cancellation is temporarily unavailable.",
        reason: cancelled.reason,
      }, { status, headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({
      run: {
        id: cancelled.run.id,
        status: cancelled.run.status,
        completedAt: cancelled.run.completedAt,
        event: cancelled.event,
      },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("DHARM Agent run cancellation unavailable:", {
      code: String(error?.code || "AGENT_RUN_CANCEL_UNAVAILABLE").slice(0, 80),
    });
    return NextResponse.json({ error: "Agent run cancellation is temporarily unavailable." }, {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
