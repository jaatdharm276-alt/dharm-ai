import { NextResponse } from "next/server";
import { resolveDharmRequestContext } from "../../../../../lib/dharm-request-context.mjs";
import { createPostgresAgentRunStore } from "../../../../../lib/dharm-agent-run-store.mjs";
import { getOrionDatabase } from "../../../../../lib/orion-db.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request) {
  const requestContext = await resolveDharmRequestContext(request, "agent");
  if (!requestContext.ok) {
    return NextResponse.json({ error: "Authenticated active tenant membership is required." }, {
      status: 401,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const runId = new URL(request.url).searchParams.get("runId") || "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(runId)) {
    return NextResponse.json({ error: "A valid runId is required." }, {
      status: 400,
      headers: { "Cache-Control": "no-store" },
    });
  }

  try {
    const store = createPostgresAgentRunStore({ pool: getOrionDatabase() });
    const run = await store.getRun(requestContext.identity, runId);
    if (!run) {
      return NextResponse.json({ error: "Agent run was not found." }, {
        status: 404,
        headers: { "Cache-Control": "no-store" },
      });
    }

    return NextResponse.json({
      run: {
        id: run.id,
        taskMode: run.taskMode,
        status: run.status,
        parentRunId: run.parentRunId,
        retryCount: run.retryCount,
        failureCode: run.failureCode,
        createdAt: run.createdAt,
        updatedAt: run.updatedAt,
        completedAt: run.completedAt,
        events: run.events,
      },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("DHARM Agent run status unavailable:", {
      code: String(error?.code || "AGENT_RUN_STATUS_UNAVAILABLE").slice(0, 80),
    });
    return NextResponse.json({ error: "Agent run status is temporarily unavailable." }, {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
