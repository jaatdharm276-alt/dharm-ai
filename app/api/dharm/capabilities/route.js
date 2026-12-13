import { NextResponse } from "next/server";
import { getDharmCapabilityRegistry } from "../../../../lib/dharm-capabilities.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";


export async function GET() {
  const capabilities = getDharmCapabilityRegistry();
  return NextResponse.json({
    product: "DHARM AI",
    version: 1,
    generatedAt: new Date().toISOString(),
    capabilities,
    limitations: [
      "Web research is read-only and subject to provider availability and request limits.",
      "Interactive browser control is not enabled; provider-side egress isolation is not yet verified.",
      "Code execution is not enabled in this DHARM build.",
      "External API connectors are not configured in this DHARM build.",
    ],
  }, { headers: { "Cache-Control": "no-store" } });
}
