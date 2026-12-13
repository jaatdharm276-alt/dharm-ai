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
      "No general interactive browser session is exposed by this endpoint.",
      "Code execution runs through a separate remote sandbox and is subject to that provider availability and limits.",
      "External API calls are restricted to explicitly configured read-only connectors.",
    ],
  }, { headers: { "Cache-Control": "no-store" } });
}
