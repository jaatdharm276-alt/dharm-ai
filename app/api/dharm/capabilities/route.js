import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function configuredConnectorCount() {
  const raw = process.env.DHARM_API_CONNECTORS_JSON;
  if (!raw) return 0;
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return 0;
    return parsed.filter((item) =>
      item &&
      typeof item.name === "string" &&
      typeof item.baseUrl === "string" &&
      typeof item.tokenEnv === "string" &&
      typeof process.env[item.tokenEnv] === "string" &&
      process.env[item.tokenEnv].length > 0
    ).length;
  } catch {
    return 0;
  }
}

export async function GET() {
  const searchEnabled = process.env.ORION_ENABLE_EXTERNAL_SEARCH !== "false";
  const connectors = configuredConnectorCount();
  return NextResponse.json({
    product: "DHARM AI",
    version: 1,
    generatedAt: new Date().toISOString(),
    capabilities: {
      text_chat: { status: process.env.GROQ_API_KEY ? "configured" : "unavailable", mode: "streaming" },
      web_research: { status: searchEnabled ? "enabled_with_provider_fallback" : "disabled", endpoint: "/api/dharm/agent", tool: "search_web" },
      code_workspace: { status: "not_configured", reason: "No isolated code execution provider is configured. Arbitrary code is never run inside the chat server." },
      external_api_connectors: { status: connectors ? "configured" : "not_configured", configuredCount: connectors, mode: "allowlisted_read_only" },
      github_repository_read: { status: process.env.GITHUB_APP_ID && process.env.GITHUB_APP_PRIVATE_KEY ? "configured_optional_session" : "not_configured" },
      identity_isolation: { status: "enabled", product: "DHARM AI", unsolicitedProductPromotion: false },
    },
    limitations: [
      "Web research is read-only and subject to provider availability and request limits.",
      "No general interactive browser session is exposed by this endpoint.",
      "Code execution requires a separately configured isolated sandbox.",
      "External API calls are restricted to explicitly configured read-only connectors.",
    ],
  }, { headers: { "Cache-Control": "no-store" } });
}
