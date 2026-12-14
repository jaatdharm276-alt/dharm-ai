export function getOrionHealth(env = process.env) {
  const chatConfigured = Boolean(String(env.GROQ_API_KEY || "").trim());
  const searchEnabled = env.ORION_ENABLE_EXTERNAL_SEARCH !== "false";
  const searchMode = !searchEnabled
    ? "disabled"
    : String(env.TAVILY_API_KEY || "").trim()
      ? "tavily-with-public-fallback"
      : "public-rss-fallback";
  const commit = String(env.VERCEL_GIT_COMMIT_SHA || env.GITHUB_SHA || "").slice(0, 12) || "local";

  // Liveness and readiness are different: the web process can be healthy
  // while the primary chat provider is not configured. Keep the endpoint
  // HTTP 200 for deployment identity checks, but report degraded readiness.
  const ready = chatConfigured;

  return {
    status: ready ? "ok" : "degraded",
    ready,
    app: "ORION AI",
    poweredBy: "Dharm AI",
    commit,
    providers: {
      chat: { configured: chatConfigured, provider: "Groq" },
      search: { enabled: searchEnabled, mode: searchMode },
    },
  };
}
