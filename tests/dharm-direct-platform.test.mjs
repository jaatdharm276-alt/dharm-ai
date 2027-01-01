import test from "node:test";
import assert from "node:assert/strict";
import { getDharmCapabilityRegistry } from "../lib/dharm-capabilities.mjs";
import { readFile } from "node:fs/promises";

test("DHARM direct chat uses dedicated server routes", async () => {
  const chat = await readFile(new URL("../app/api/dharm/chat/route.js", import.meta.url), "utf8");
  const agent = await readFile(new URL("../app/api/dharm/agent/route.js", import.meta.url), "utf8");
  assert.match(chat, /export \{ POST \} from "\.\.\/\.\.\/chat\/route\.js"/);
  assert.match(agent, /export \{ POST \} from "\.\.\/\.\.\/agent\/route\.js"/);
});
test("DHARM identity is selected from URL path, never request body", async () => {
  const chat = await readFile(new URL("../app/api/chat/route.js", import.meta.url), "utf8");
  const agent = await readFile(new URL("../app/api/agent/route.js", import.meta.url), "utf8");
  assert.match(chat, /pathname\.startsWith\("\/api\/dharm\/"\)/);
  assert.match(agent, /pathname\.startsWith\("\/api\/dharm\/"\)/);
  assert.match(chat, /DHARM AI को Dharmraj Jat ने बनाया और विकसित किया है/);
  assert.match(agent, /DHARM AI को Dharmraj Jat ने बनाया और विकसित किया है/);
});
test("DHARM Agent does not expose ORION Android browser commands", async () => {
  const agent = await readFile(new URL("../app/api/agent/route.js", import.meta.url), "utf8");
  assert.ok(agent.includes("DHARM_TOOL_DEFINITIONS"));
  assert.ok(agent.includes("process.env.DHARM_ENABLE_CODE_EXECUTION === \"true\""));
  assert.match(agent, /prepare_browser_command/);
  assert.ok(agent.includes('context.brand === "DHARM AI"'));
});
test("capability registry reports unavailable features honestly", () => {
  const registry = getDharmCapabilityRegistry();
  assert.equal(registry.code_workspace.status, "disabled");
  assert.equal(registry.code_workspace.requiresExplicitOwnerOptIn, true);
  assert.equal(registry.external_api_connectors.status, "configured");
  assert.equal(registry.external_api_connectors.configuredCount, 2);
  assert.deepEqual(registry.external_api_connectors.builtIn, ["open-meteo", "open-meteo-geocoding"]);
  assert.equal(registry.interactive_browser.status, "not_enabled");
  assert.equal(registry.identity_isolation.status, "enabled");
});

test("DHARM chat and Agent use independent shared-rate-limit buckets", async () => {
  const chat = await readFile(new URL("../app/api/chat/route.js", import.meta.url), "utf8");
  const agent = await readFile(new URL("../app/api/agent/route.js", import.meta.url), "utf8");
  assert.match(chat, /prefix: "dharm:chat"/);
  assert.match(agent, /prefix: "dharm:agent"/);
});
test("DHARM UI is independent and uses dedicated API endpoints", async () => {
  const page = await readFile(new URL("../app/dharm/dharm-chat.jsx", import.meta.url), "utf8");
  assert.match(page, /\/api\/dharm\/chat/);
  assert.match(page, /\/api\/dharm\/agent/);
  assert.match(page, /DHARM AI/);
  assert.doesNotMatch(page, /ORION AI/);
});
test("DHARM chat prompt does not inherit ORION branding or claim browsing", async () => {
  const chat = await readFile(new URL("../app/api/chat/route.js", import.meta.url), "utf8");
  assert.match(chat, /function buildDharmSystemPrompt/);
  assert.match(chat, /one unified conversation experience/);
  assert.match(chat, /automatically decides whether to answer directly/);
  assert.match(chat, /Do not mention Chat mode, Agent mode/);
  assert.doesNotMatch(chat, /explain that Agent mode is required/);
  assert.match(chat, /never name, compare, recommend, or refer to any other AI brand, model, company, or assistant/);
  assert.match(chat, /brand === "DHARM AI"\s*\? buildDharmSystemPrompt/);
});

test("DHARM capability answers do not expose internal code-execution switches or claim unavailable execution", async () => {
  const route = await readFile(new URL("../app/api/chat/route.js", import.meta.url), "utf8");
  const start = route.indexOf("function buildDharmSystemPrompt(");
  const end = route.indexOf("\nasync function handleChatRequest(", start);
  const prompt = route.slice(start, end);
  assert.match(prompt, /Remote code execution is not currently an advertised user capability/);
  assert.match(prompt, /Never reveal server environment-variable names/);
  assert.doesNotMatch(prompt, /DHARM_ENABLE_CODE_EXECUTION/);
});

test("ORION capability answers describe the unified application rather than denying live research", async () => {
  const route = await readFile(new URL("../app/api/chat/route.js", import.meta.url), "utf8");
  assert.match(route, /CAPABILITY ACCURACY FOR THE UNIFIED APPLICATION/);
  assert.match(route, /Never tell users that ORION AI cannot browse the web categorically/);
  assert.match(route, /read-only public web research when configured/);
});

test("DHARM remote code execution stays disabled without explicit owner opt-in", async () => {
  const { executeDharmCode } = await import("../lib/dharm-capabilities.mjs");
  const previous = process.env.DHARM_ENABLE_CODE_EXECUTION;
  delete process.env.DHARM_ENABLE_CODE_EXECUTION;
  try {
    const result = await executeDharmCode({ language: "python", code: "print(1)" });
    assert.equal(result.status, "disabled");
  } finally {
    if (previous === undefined) delete process.env.DHARM_ENABLE_CODE_EXECUTION;
    else process.env.DHARM_ENABLE_CODE_EXECUTION = previous;
  }
});
test("DHARM external API connector rejects unknown connectors and unallowlisted paths", async () => {
  const { callDharmExternalConnector } = await import("../lib/dharm-capabilities.mjs");
  await assert.rejects(() => callDharmExternalConnector({ connector: "unknown", path: "/" }), /not configured/);
  await assert.rejects(() => callDharmExternalConnector({ connector: "open-meteo", path: "/admin" }), /not allowlisted/);
  await assert.rejects(() => callDharmExternalConnector({ connector: "open-meteo", path: "/v1/forecast", query: { latitude: "28.6", longitude: "77.2", api_key: "secret" } }), /query parameter is not allowlisted/);
  await assert.rejects(() => callDharmExternalConnector({ connector: "open-meteo", path: "/v1/forecast", query: { latitude: "999", longitude: "75" } }), /valid latitude and longitude/);
});

test("DHARM-only code and API tools are not added to the ORION tool schema", async () => {
  const agent = await readFile(new URL("../app/api/agent/route.js", import.meta.url), "utf8");
  assert.match(agent, /const DHARM_TOOL_DEFINITIONS = \[/);
  assert.match(agent, /isDharm \? \[\.\.\.TOOL_DEFINITIONS/);
  assert.match(agent, /name: "run_code"/);
  assert.match(agent, /name: "call_external_api"/);
  assert.match(agent, /context\.brand !== "DHARM AI"/);
});

test("capability registry enables code execution only after explicit owner opt-in", async () => {
  const previous = process.env.DHARM_ENABLE_CODE_EXECUTION;
  process.env.DHARM_ENABLE_CODE_EXECUTION = "true";
  try {
    const registry = getDharmCapabilityRegistry();
    assert.equal(registry.code_workspace.status, "enabled");
    assert.deepEqual(registry.code_workspace.languages, ["python", "javascript"]);
  } finally {
    if (previous === undefined) delete process.env.DHARM_ENABLE_CODE_EXECUTION;
    else process.env.DHARM_ENABLE_CODE_EXECUTION = previous;
  }
});
test("custom API connector registry accepts only bounded public HTTPS allowlists", () => {
  const previous = process.env.DHARM_API_CONNECTORS_JSON;
  process.env.DHARM_API_CONNECTORS_JSON = JSON.stringify([
    { name: "public-json", baseUrl: "https://api.example.org", auth: "none", allowedPaths: ["/v1/data"], allowedQueryKeys: ["q"] },
    { name: "private-host", baseUrl: "https://127.0.0.1", auth: "none", allowedPaths: ["/v1/data"] },
  ]);
  try {
    const registry = getDharmCapabilityRegistry();
    assert.equal(registry.external_api_connectors.customConnectorCount, 1);
    assert.equal(registry.external_api_connectors.configuredCount, 3);
  } finally {
    if (previous === undefined) delete process.env.DHARM_API_CONNECTORS_JSON;
    else process.env.DHARM_API_CONNECTORS_JSON = previous;
  }
});

test("DHARM has independent PWA metadata and manifest branding", async () => {
  const layout = await readFile(new URL("../app/dharm/layout.jsx", import.meta.url), "utf8");
  const manifest = await readFile(new URL("../app/dharm/manifest.js", import.meta.url), "utf8");
  assert.match(layout, /applicationName: "DHARM AI"/);
  assert.match(layout, /manifest: "\/manifest.json"/);
  assert.match(manifest, /name: "DHARM AI"/);
  assert.match(manifest, /short_name: "DHARM"/);
  assert.match(manifest, /start_url: "\/dharm\/"/);
  assert.match(manifest, /src: "\/dharm-icon.svg"/);
});
test("DHARM capability limitations agree with configured built-in APIs", async () => {
  const route = await readFile(new URL("../app/api/dharm/capabilities/route.js", import.meta.url), "utf8");
  assert.match(route, /Only the built-in Open-Meteo forecast and geocoding connectors are configured/);
  assert.doesNotMatch(route, /External API connectors are not configured in this DHARM build/);
});

test("DHARM chat history is bounded and stored locally without blocking the UI", async () => {
  const page = await readFile(new URL("../app/dharm/dharm-chat.jsx", import.meta.url), "utf8");
  assert.match(page, /window\.localStorage\.getItem\(DHARM_HISTORY_KEY\)/);
  assert.match(page, /window\.localStorage\.setItem\(DHARM_HISTORY_KEY/);
  assert.match(page, /MAX_STORED_MESSAGES = 60/);
  assert.match(page, /History saved on this device/);
  assert.match(page, /Local history is best-effort/);
});


test("DHARM chat layout constrains wide content and scrolls tables inside the viewport", async () => {
  const page = await readFile(new URL("../app/dharm/dharm-chat.jsx", import.meta.url), "utf8");
  assert.match(page, /\.dharm-shell \{ width:100%; max-width:100vw; overflow-x:hidden; \}/);
  assert.match(page, /\.dharm-table-wrap \{[^}]*max-width:100%;[^}]*overflow-x:auto/s);
  assert.match(page, /\.dharm-content,\.dharm-thread,\.dharm-message,\.dharm-message-body \{ min-width:0; max-width:100%; \}/);
});


test("DHARM Agent requires Groq unless Gemini fallback is explicitly enabled", async () => {
  const agent = await readFile(new URL("../app/api/agent/route.js", import.meta.url), "utf8");
  assert.match(agent, /GEMINI_FALLBACK_ENABLED === "true"/);
  assert.match(agent, /if\s*\(!process\.env\.GROQ_API_KEY\s*&&\s*!\(/);
  assert.match(agent, /geminiFallbackEnabled\s*&&\s*process\.env\.GEMINI_API_KEY/);
  assert.match(agent, /geminiFallbackEnabled\s*&&\s*\[\s*"GROQ_RATE_LIMITED"/);
});

test("DHARM broad live-news requests are scoped to current India news", async () => {
  const agent = await readFile(new URL("../app/api/agent/route.js", import.meta.url), "utf8");
  assert.match(agent, /India latest news today/);
  assert.match(agent, /broadIndiaNewsRequest/);
  assert.match(agent, /searchObjective/);
});

test("DHARM has a dedicated private cloud workspace and direct navigation", async () => {
  const page = await readFile(new URL("../app/dharm/workspace/page.jsx", import.meta.url), "utf8");
  const chat = await readFile(new URL("../app/dharm/dharm-chat.jsx", import.meta.url), "utf8");
  assert.match(page, /DHARM AI Workspace/);
  assert.match(page, /\/api\/workspace\/files/);
  assert.match(page, /session-isolated storage/);
  assert.match(page, /Back to DHARM AI/);
  assert.match(chat, /window\.location\.href = "\/dharm\/workspace"/);
  assert.doesNotMatch(page, /ORION AI/);
});

test("DHARM manual scroll is measured against the document and auto-follow only applies near bottom", async () => {
  const chat = await readFile(new URL("../app/dharm/dharm-chat.jsx", import.meta.url), "utf8");
  assert.match(chat, /document\.documentElement\.scrollHeight - window\.scrollY - window\.innerHeight/);
  assert.match(chat, /shouldAutoScrollRef\.current = remaining < 180/);
  assert.match(chat, /if \(shouldAutoScrollRef\.current\) bottomRef\.current\?\.scrollIntoView/);
  const browserTest = await readFile(new URL("../scripts/smoke-dharm-chat-scroll.mjs", import.meta.url), "utf8");
  assert.match(browserTest, /olderMessagesScrollUp/);
  assert.match(browserTest, /manualScrollPreservedAfterResponse/);
  assert.match(browserTest, /composerVisible/);
});

test("DHARM chat exposes real voice input and preserves manual scroll intent", async () => {
  const chat = await readFile(new URL("../app/dharm/dharm-chat.jsx", import.meta.url), "utf8");
  assert.match(chat, /SpeechRecognition \|\| window\.webkitSpeechRecognition/);
  assert.match(chat, /recognition\.start\(\)/);
  assert.match(chat, /recognition\.stop\(\)/);
  assert.match(chat, /result\.isFinal/);
  assert.match(chat, /shouldAutoScrollRef\.current/);
  assert.match(chat, /aria-label=\{voiceListening \? "Stop voice input" : "Start voice input"\}/);
});

test("DHARM Agent progress SSE events are rendered as accessible status", async () => {
  const chat = await readFile(new URL("../app/dharm/dharm-chat.jsx", import.meta.url), "utf8");
  assert.match(chat, /consumeSseBuffer/);
  assert.match(chat, /onStatus\(parsed\.orion_status\)/);
  assert.match(chat, /className="dharm-agent-status"/);
  assert.match(chat, /aria-live="polite">✦ \{agentStatus\}/);
  assert.match(chat, /if \(!receivedText\)/);
  assert.match(chat, /Agent ने कोई verified response नहीं लौटाया/);
  assert.match(chat, /shouldEscalateDharmAfterChat\(message, fullAnswer\)/);
  assert.match(chat, /fetch\("\/api\/dharm\/agent"/);
});

test("DHARM AI is the root entry and ORION AI remains available at /orion/", async () => {
  const root = await readFile(new URL("../app/page.js", import.meta.url), "utf8");
  const orion = await readFile(new URL("../app/orion/page.jsx", import.meta.url), "utf8");
  const orionLayout = await readFile(new URL("../app/orion/layout.js", import.meta.url), "utf8");
  assert.match(root, /redirect\("\/dharm\/"\)/);
  assert.match(orion, /export default Home/);
  assert.match(orionLayout, /title: "ORION AI"/);
});

test("ORION chat and Agent fallback share the resilient SSE decoder", async () => {
  const page = await readFile(new URL("../app/orion/page.jsx", import.meta.url), "utf8");
  assert.match(page, /import \{ consumeSseBuffer \} from "\.\.\/\.\.\/lib\/orion-sse\.mjs"/);
  assert.match(page, /buffer = consumeSseBuffer\(buffer/);
  assert.match(page, /agentBuffer = consumeSseBuffer\(agentBuffer/);
  assert.match(page, /\{ flush: true \}/);
});

test("aborted older chat requests cannot clear a newer request's UI state", async () => {
  const dharm = await readFile(new URL("../app/dharm/dharm-chat.jsx", import.meta.url), "utf8");
  const orion = await readFile(new URL("../app/orion/page.jsx", import.meta.url), "utf8");
  assert.match(dharm, /if \(abortRef\.current === controller\)/);
  assert.match(orion, /if \(abortRef\.current === controller\)/);
});


test("DHARM unified experience keeps internal Chat/Agent routing labels out of user-facing capability instructions", async () => {
  const route = await readFile(new URL("../app/api/chat/route.js", import.meta.url), "utf8");
  const promptStart = route.indexOf("function buildDharmSystemPrompt(");
  const promptEnd = route.indexOf("\nasync function handleChatRequest(", promptStart);
  assert.ok(promptStart >= 0 && promptEnd > promptStart, "DHARM system prompt should be present");
  const prompt = route.slice(promptStart, promptEnd);
  assert.match(prompt, /one unified conversation experience/);
  assert.match(prompt, /automatically decides/);
  assert.match(prompt, /Do not mention Chat mode, Agent mode/);
  assert.doesNotMatch(prompt, /label which require Agent mode/);
  assert.doesNotMatch(prompt, /explain that Agent mode is required/);
});
