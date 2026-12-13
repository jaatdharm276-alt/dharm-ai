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

const dharmCodeResponse = await fetch("http://127.0.0.1:3000/api/dharm/code", {
  method: "POST",
  headers: { "Content-Type": "application/json", Origin: "http://127.0.0.1:3000" },
  body: JSON.stringify({ language: "python", code: "print(1)" }),
  signal: AbortSignal.timeout(10_000),
});
if (dharmCodeResponse.status !== 503) {
  throw new Error("DHARM Code Workspace must remain disabled until explicit owner opt-in; got HTTP " + dharmCodeResponse.status);
}
