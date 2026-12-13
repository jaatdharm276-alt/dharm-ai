export function getDharmCapabilityRegistry() {
  const groqConfigured = Boolean(process.env.GROQ_API_KEY);
  const searchEnabled = process.env.ORION_ENABLE_EXTERNAL_SEARCH !== "false";
  return {
    text_chat: { status: groqConfigured ? "configured" : "unavailable", mode: "streaming" },
    agent_reasoning: { status: groqConfigured ? "configured" : "unavailable", provider: groqConfigured ? "Groq" : null },
    web_research: { status: searchEnabled ? "enabled_with_provider_fallback" : "disabled", mode: "read_only", endpoint: "/api/dharm/agent" },
    code_workspace: { status: "not_enabled", reason: "A separately isolated, authenticated execution service is not deployed yet." },
    external_api_connectors: { status: "not_configured", configuredCount: 0, mode: "disabled_until_allowlisted" },
    interactive_browser: { status: "not_enabled", reason: "Provider-side network egress isolation is not yet verified." },
    identity_isolation: { status: "enabled", product: "DHARM AI", unsolicitedProductPromotion: false },
  };
}
