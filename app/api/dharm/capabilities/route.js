import { NextResponse } from "next/server";
import { getDharmCapabilityRegistry } from "../../../../lib/dharm-capabilities.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";


export async function GET() {
  const capabilities = getDharmCapabilityRegistry();
  const limitations = [
    "Web research is read-only and subject to provider availability and request limits.",
    ...(capabilities.interactive_browser.status !== "enabled"
      ? ["Interactive browser control is not enabled; provider-side egress isolation is not yet verified."]
      : []),
    ...(capabilities.code_workspace.status !== "enabled"
      ? ["Remote code execution is disabled until the server owner explicitly opts in."]
      : ["Code snippets are sent to an isolated remote sandbox; never submit secrets or sensitive source code."]),
    ...(capabilities.external_api_connectors.customConnectorCount === 0
      ? ["Only the built-in Open-Meteo forecast and geocoding connectors are configured; custom connectors require server-owner configuration."]
      : []),
    ...(capabilities.voice_input.serverTranscription === "unavailable"
      ? ["Voice input uses browser-native push-to-talk; server-side transcription is not configured."]
      : []),
    ...(capabilities.voice_output.status !== "available"
      ? ["Voice output is unavailable until an approved speech playback adapter is configured."]
      : []),
  ];
  return NextResponse.json({
    product: "DHARM AI",
    version: 1,
    generatedAt: new Date().toISOString(),
    capabilities,
    limitations,
  }, { headers: { "Cache-Control": "no-store" } });
}
