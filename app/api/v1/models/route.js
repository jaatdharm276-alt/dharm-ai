import { NextResponse } from "next/server";
import { getDharmCapabilityRegistry } from "../../../../lib/dharm-capabilities.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const capabilities = getDharmCapabilityRegistry();
  return NextResponse.json({
    product: "DHARM AI",
    models: [
      {
        id: "dharm-chat",
        status: capabilities.text_chat.status,
        capabilities: ["text", "streaming"],
      },
      {
        id: "dharm-agent",
        status: capabilities.agent_reasoning.status,
        capabilities: ["reasoning", "bounded_tools", "task_lifecycle"],
      },
    ],
  }, { headers: { "Cache-Control": "no-store" } });
}
