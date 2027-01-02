const endpoint = process.env.ORION_CHAT_URL || "http://127.0.0.1:3000/api/chat";
const healthUrl = process.env.ORION_HEALTH_URL || "http://127.0.0.1:3000/api/health";
const expectedSha = process.env.ORION_EXPECTED_DEPLOYMENT_SHA;
if (!expectedSha) throw new Error("ORION_EXPECTED_DEPLOYMENT_SHA must be the exact checked-out commit SHA.");

for (const [name, value] of [["ORION_CHAT_URL", endpoint], ["ORION_HEALTH_URL", healthUrl]]) {
  const parsed = new URL(value);
  if (parsed.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(parsed.hostname)) {
    throw new Error(name + " must be an HTTP loopback URL.");
  }
}

const health = await fetch(healthUrl, { cache: "no-store" });
if (!health.ok) throw new Error("Local ORION health check returned HTTP " + health.status);
const healthPayload = await health.clone().json();
if (JSON.stringify(healthPayload).includes("Groq") || JSON.stringify(healthPayload).includes("Gemini")) {
  throw new Error("DHARM health response exposed an external model provider name.");
}
const actualSha = health.headers.get("x-orion-deployment-sha") || "";
if (actualSha.toLowerCase() !== expectedSha.toLowerCase()) {
  throw new Error("Local server SHA mismatch. Expected " + expectedSha + ", received " + (actualSha || "missing") + ".");
}

const response = await fetch(endpoint, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ message: "2 + 2", history: [], memories: [] }),
  signal: AbortSignal.timeout(20_000),
});
if (!response.ok) {
  const detail = (await response.text()).slice(0, 800);
  throw new Error("Local ORION Chat API returned HTTP " + response.status + ": " + detail);
}
if (!response.body) throw new Error("Local ORION Chat API returned no response stream.");

const raw = await response.text();
const answer = raw.split("\n").flatMap((line) => {
  const data = line.trim().startsWith("data:") ? line.trim().slice(5).trim() : "";
  if (!data || data === "[DONE]") return [];
  try {
    const event = JSON.parse(data);
    const delta = event.choices?.[0]?.delta?.content;
    return typeof delta === "string" ? [delta] : [];
  } catch {
    return [];
  }
}).join("");
if (!/=\s*4(?:\.0*)?\b/.test(answer)) {
  throw new Error("Local deterministic Chat utility returned an unexpected answer: " + answer.slice(0, 800));
}

console.log(JSON.stringify({
  status: "passed",
  deploymentSha: actualSha,
  endpoint,
  test: "offline arithmetic through the production Chat route",
  answer,
}, null, 2));

async function readSseAnswer(response, label) {
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 800);
    throw new Error(label + " returned HTTP " + response.status + ": " + detail);
  }
  if (!response.body) throw new Error(label + " returned no response stream.");
  const raw = await response.text();
  return raw.split("\n").flatMap((line) => {
    const data = line.trim().startsWith("data:") ? line.trim().slice(5).trim() : "";
    if (!data || data === "[DONE]") return [];
    try {
      const event = JSON.parse(data);
      const delta = event.choices?.[0]?.delta?.content;
      return typeof delta === "string" ? [delta] : [];
    } catch {
      return [];
    }
  }).join("");
}

const dharmChatUrl = "http://127.0.0.1:3000/api/dharm/chat";
const dharmAgentUrl = "http://127.0.0.1:3000/api/dharm/agent";
for (const [name, url] of [["DHARM_CHAT_URL", dharmChatUrl], ["DHARM_AGENT_URL", dharmAgentUrl]]) {
  const parsed = new URL(url);
  if (parsed.protocol !== "http:" || parsed.hostname !== "127.0.0.1") {
    throw new Error(name + " must be an HTTP loopback URL.");
  }
}
const dharmChatResponse = await fetch(dharmChatUrl, {
  method: "POST",
  headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
  body: JSON.stringify({ message: "Who created DHARM AI?", messages: [], taskMode: "chat" }),
  signal: AbortSignal.timeout(20_000),
});
const dharmChatAnswer = await readSseAnswer(dharmChatResponse, "Local DHARM Chat API");
if (!dharmChatAnswer.includes("DHARM AI को Dharmraj Jat ने बनाया और विकसित किया है")) {
  throw new Error("DHARM Chat identity isolation failed: " + dharmChatAnswer.slice(0, 800));
}
const dharmAgentResponse = await fetch(dharmAgentUrl, {
  method: "POST",
  headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
  body: JSON.stringify({ message: "Who created DHARM AI?", messages: [] }),
  signal: AbortSignal.timeout(20_000),
});
const dharmAgentAnswer = await readSseAnswer(dharmAgentResponse, "Local DHARM Agent API");
if (!dharmAgentAnswer.includes("DHARM AI को Dharmraj Jat ने बनाया और विकसित किया है")) {
  throw new Error("DHARM Agent identity isolation failed: " + dharmAgentAnswer.slice(0, 800));
}
const capabilityResponse = await fetch("http://127.0.0.1:3000/api/dharm/capabilities", { cache: "no-store" });
if (!capabilityResponse.ok) throw new Error("DHARM capabilities endpoint returned HTTP " + capabilityResponse.status);
const capabilityPayload = await capabilityResponse.json();
if (capabilityPayload.product !== "DHARM AI" ||
    capabilityPayload.capabilities?.code_workspace?.status !== "disabled" ||
    capabilityPayload.capabilities?.interactive_browser?.status !== "not_enabled") {
  throw new Error("DHARM capability registry returned an inaccurate product/capability state.");
}

const versionedModelsResponse = await fetch("http://127.0.0.1:3000/api/v1/models", { cache: "no-store" });
if (!versionedModelsResponse.ok) throw new Error("Versioned DHARM model catalogue returned HTTP " + versionedModelsResponse.status);
const versionedModels = await versionedModelsResponse.json();
if (versionedModels.product !== "DHARM AI" ||
    !versionedModels.models?.some(model => model.id === "dharm-chat") ||
    !versionedModels.models?.some(model => model.id === "dharm-agent") ||
    JSON.stringify(versionedModels).includes("Groq") ||
    JSON.stringify(versionedModels).includes("Gemini")) {
  throw new Error("Versioned DHARM model catalogue exposed an invalid or provider-specific response.");
}

const versionedCapabilitiesResponse = await fetch("http://127.0.0.1:3000/api/v1/capabilities", { cache: "no-store" });
if (!versionedCapabilitiesResponse.ok) throw new Error("Versioned DHARM capabilities returned HTTP " + versionedCapabilitiesResponse.status);
const versionedCapabilities = await versionedCapabilitiesResponse.json();
if (versionedCapabilities.product !== "DHARM AI" ||
    versionedCapabilities.capabilities?.voice_input?.status !== "browser_native_push_to_talk" ||
    versionedCapabilities.capabilities?.voice_output?.status !== "browser_native") {
  throw new Error("Versioned DHARM capabilities returned inaccurate voice availability.");
}

const versionedChatAnswer = await readSseAnswer(await fetch("http://127.0.0.1:3000/api/v1/chat/completions", {
  method: "POST",
  headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
  body: JSON.stringify({ message: "Who created DHARM AI?", messages: [], taskMode: "chat" }),
  signal: AbortSignal.timeout(20_000),
}), "Versioned DHARM Chat API");
if (!versionedChatAnswer.includes("DHARM AI को Dharmraj Jat ने बनाया और विकसित किया है")) {
  throw new Error("Versioned Chat API did not preserve DHARM identity routing.");
}

const versionedAgentAnswer = await readSseAnswer(await fetch("http://127.0.0.1:3000/api/v1/agents/runs", {
  method: "POST",
  headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
  body: JSON.stringify({ message: "Who created DHARM AI?", messages: [] }),
  signal: AbortSignal.timeout(20_000),
}), "Versioned DHARM Agent API");
if (!versionedAgentAnswer.includes("DHARM AI को Dharmraj Jat ने बनाया और विकसित किया है")) {
  throw new Error("Versioned Agent API did not preserve DHARM identity routing.");
}

const protectedRunResponse = await fetch("http://127.0.0.1:3000/api/v1/agents/runs/00000000-0000-4000-8000-000000000099", { cache: "no-store" });
if (protectedRunResponse.status !== 401) {
  throw new Error("Versioned Agent run status endpoint must deny unauthenticated access; received HTTP " + protectedRunResponse.status);
}
const invalidRetryResponse = await fetch("http://127.0.0.1:3000/api/v1/agents/runs/not-a-uuid/retry", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ message: "retry test" }),
});
if (invalidRetryResponse.status !== 400) {
  throw new Error("Versioned Agent retry endpoint must reject malformed run IDs; received HTTP " + invalidRetryResponse.status);
}
const protectedRetrievalResponse = await fetch("http://127.0.0.1:3000/api/v1/retrieval/query", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ query: "tenant private knowledge", limit: 5 }),
});
if (![401, 503].includes(protectedRetrievalResponse.status)) {
  throw new Error("Versioned retrieval endpoint must fail closed for unauthenticated access; received HTTP " + protectedRetrievalResponse.status);
}
