import {
  assertDeploymentCommit,
  assertVerifiedAgentResponse,
} from "../lib/orion-agent-e2e-assertions.mjs";

const endpoint = process.env.ORION_AGENT_URL;
if (!endpoint) {
  throw new Error("ORION_AGENT_URL must be set explicitly; refusing to fall back to a stale Preview deployment.");
}
const parsedEndpoint = new URL(endpoint);
if (parsedEndpoint.protocol !== "https:") {
  throw new Error("ORION_AGENT_URL must use HTTPS.");
}

const expectedDeploymentSha = process.env.ORION_EXPECTED_DEPLOYMENT_SHA;
if (!expectedDeploymentSha) {
  throw new Error("ORION_EXPECTED_DEPLOYMENT_SHA must be set to the exact Git commit being tested.");
}

const controller = new AbortController();
const timeout = setTimeout(() => controller.abort(), 150_000);

try {
  let response;
  let deploymentSha = "";
  for (let attempt = 1; attempt <= 12; attempt += 1) {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(process.env.VERCEL_AUTOMATION_BYPASS_SECRET
          ? { "x-vercel-protection-bypass": process.env.VERCEL_AUTOMATION_BYPASS_SECRET }
          : {}),
      },
      body: JSON.stringify({
        message: "Use only this official Department of School Education & Literacy, Ministry of Education, Government of India HTML page: https://www.dsel-education.gov.in/offerings/schemes-and-services/details/samagra-shiksha-QzM4gTMtQWa . According to the Department's stated objectives, which centrally sponsored school-education scheme supports States and UTs in implementing the Right of Children to Free and Compulsory Education (RTE) Act, 2009? Give the scheme name and explain that objective. Cite this exact HTTPS page URL.",
        messages: [],
        memories: [],
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 800);
      throw new Error("DHARM Agent API returned HTTP " + response.status + ": " + detail);
    }
    if (!response.body) throw new Error("ORION Agent API did not return a response stream.");
    deploymentSha = response.headers.get("x-orion-deployment-sha") || "";
    if (deploymentSha.toLowerCase() === expectedDeploymentSha.toLowerCase()) break;
    await response.body.cancel().catch(() => {});
    if (attempt === 12) assertDeploymentCommit(deploymentSha, expectedDeploymentSha);
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  assertDeploymentCommit(deploymentSha, expectedDeploymentSha);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let answer = "";
  const stages = [];
  const taskEvents = [];
  let terminalStage = "";
  let searchSucceeded = false;
  let toolFailed = false;

  while (true) {
    const part = await reader.read();
    if (part.done) break;
    buffer += decoder.decode(part.value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    for (const raw of lines) {
      const line = raw.trim();
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      try {
        const event = JSON.parse(data);
        if (event.dharm_task && typeof event.dharm_task === "object") taskEvents.push(event.dharm_task);
        if (event.orion_status?.detail) stages.push(event.orion_status.detail);
        if (event.orion_status?.stage) terminalStage = event.orion_status.stage;
        if (event.orion_status?.stage === "tool_error") toolFailed = true;
        if (
          event.orion_status?.stage === "tool_completed" &&
          /वेब खोज से (?:परिणाम मिले|प्रासंगिक स्रोत मिले)|web search completed/i.test(event.orion_status?.detail || "")
        ) {
          searchSucceeded = true;
        }
        const delta = event.choices?.[0]?.delta?.content;
        if (typeof delta === "string") answer += delta;
      } catch {
        // Ignore non-JSON stream fragments; continue parsing the SSE response.
      }
    }
  }

  if (!/Samagra\s+Shiksha/i.test(answer)) {
    throw new Error(
      "Official DSEL page answer did not identify Samagra Shiksha. " +
      "Observed stages: " + [...new Set(stages)].join(" | ") +
      "\nAgent response: " + answer.slice(0, 1200),
    );
  }

  const taskStates = taskEvents.map((event) => event.state);
  const terminalEvents = taskEvents.filter((event) => event.type === "done");
  if (
    taskEvents.length < 4 ||
    taskStates[0] !== "planning" ||
    taskStates.at(-1) !== "completed" ||
    terminalEvents.length !== 1 ||
    taskEvents.some((event, index) => event.sequence !== index + 1)
  ) {
    throw new Error(
      "DHARM task lifecycle did not emit one ordered completed terminal event. " +
      "Observed lifecycle: " + JSON.stringify(taskEvents).slice(0, 1800),
    );
  }

  let evidence;
  try {
    evidence = assertVerifiedAgentResponse({
      terminalStage,
      toolFailed,
      searchSucceeded,
      answer,
      expectedHost: "www.dsel-education.gov.in",
    });
  } catch (error) {
    throw new Error(
      error.message +
      "\\nObserved stages: " + [...new Set(stages)].join(" | ") +
      "\\nSearch succeeded: " + searchSucceeded +
      "\\nTool failed: " + toolFailed +
      "\\nAgent response: " + answer.slice(0, 1800),
    );
  }

  const chatEndpoint = endpoint.replace(/\/api\/dharm\/agent$/, "/api/dharm/chat");
  const chatResponse = await fetch(chatEndpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(process.env.VERCEL_AUTOMATION_BYPASS_SECRET
        ? { "x-vercel-protection-bypass": process.env.VERCEL_AUTOMATION_BYPASS_SECRET }
        : {}),
    },
    body: JSON.stringify({
      message: "Reply with exactly these words: DHARM CHAT BACKUP OK",
      messages: [],
      taskMode: "chat",
    }),
    signal: controller.signal,
  });
  if (!chatResponse.ok) {
    const detail = (await chatResponse.text()).slice(0, 800);
    throw new Error("DHARM Chat fallback returned HTTP " + chatResponse.status + ": " + detail);
  }
  const chatRaw = await chatResponse.text();
  const chatAnswer = chatRaw.split("\n").flatMap((line) => {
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
  if (!/DHARM CHAT BACKUP OK/i.test(chatAnswer)) {
    throw new Error("DHARM Chat did not complete through the configured Groq provider. Observed answer: " + chatAnswer.slice(0, 800));
  }

  console.log(JSON.stringify({
    status: "passed",
    terminalStage,
    searchSucceeded,
    toolFailed,
    endpoint,
    deploymentSha,
    expectedDeploymentSha,
    evidenceStatus: "verified-agent-answer",
    chatFallbackStatus: "passed",
    citedSources: evidence.citedSources,
    matchingSourceHosts: evidence.matchingSourceHosts,
    responseCharacters: answer.length,
    observedStages: [...new Set(stages)].slice(0, 12),
    taskLifecycle: taskEvents,
    answer: answer.slice(0, 1400),
  }, null, 2));
} finally {
  clearTimeout(timeout);
}
