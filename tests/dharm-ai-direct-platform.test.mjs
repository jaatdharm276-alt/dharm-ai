import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("DHARM Direct Chat route re-exports the shared handler with Node runtime", async () => {
  const route = await readFile(new URL("../app/api/dharm/chat/route.js", import.meta.url), "utf8");
  assert.match(route, /export const runtime = "nodejs"/);
  assert.match(route, /export const dynamic = "force-dynamic"/);
  assert.match(route, /export \{ POST \} from "\.\.\/\.\.\/chat\/route\.js"/);
});

test("Direct Chat page calls the dedicated DHARM API and preserves ORION as a separate product", async () => {
  const page = await readFile(new URL("../app/dharm/dharm-chat.jsx", import.meta.url), "utf8");
  assert.match(page, /DHARM AI/);
  assert.match(page, /\/api\/dharm\/chat/);
  assert.match(page, /ORION AI/);
  assert.match(page, /text\/event-stream|response\.body\.getReader/);
  assert.doesNotMatch(page, /DHARM AI can make mistakes/);
  assert.match(page, /Created by Dharmraj Jat/);
});

test("shared chat handler selects DHARM identity from the server route, not request body", async () => {
  const route = await readFile(new URL("../app/api/chat/route.js", import.meta.url), "utf8");
  assert.match(route, /pathname\.startsWith\("\/api\/dharm\/"\)/);
  assert.match(route, /handleChatRequest\(body, request\.signal, brand\)/);
  assert.match(route, /replaceAll\(CURRENT_BRAND, "DHARM AI"\)/);
  assert.match(route, /GROQ_API_KEY/);
});

test("DHARM identity prompt suppresses unsolicited ORION promotion and invented cutoff claims", async () => {
  const route = await readFile(new URL("../app/api/chat/route.js", import.meta.url), "utf8");
  assert.match(route, /Do not mention ORION AI, other products, product relationships/);
  assert.match(route, /Do not state "knowledge is current until 2024-06"/);
  assert.match(route, /This endpoint does NOT currently provide live web search\/browsing/);
  assert.match(route, /Do not insert a self-introduction, creator credit, ORION AI relationship/);
  assert.doesNotMatch(route, /available knowledge \(2024-06\)/);
});

test("DHARM capability registry exposes truthful runtime capability states", async () => {
  const registry = await readFile(new URL("../lib/dharm-capabilities.mjs", import.meta.url), "utf8");
  const endpoint = await readFile(new URL("../app/api/dharm/capabilities/route.js", import.meta.url), "utf8");
  assert.match(registry, /export function getDharmCapabilityRegistry/);
  assert.match(registry, /configured_provider_tested_in_ci/);
  assert.match(registry, /allowlisted_read_only/);
  assert.match(endpoint, /getDharmCapabilityRegistry/);
});

test("DHARM Agent endpoint reuses bounded agent engine with server-selected identity", async () => {
  const alias = await readFile(new URL("../app/api/dharm/agent/route.js", import.meta.url), "utf8");
  const agent = await readFile(new URL("../app/api/agent/route.js", import.meta.url), "utf8");
  assert.match(alias, /export \{ POST \} from "\.\.\/\.\.\/agent\/route\.js"/);
  assert.match(agent, /pathname\.startsWith\("\/api\/dharm\/"\)/);
  assert.match(agent, /You are DHARM AI, an independent AI platform/);
  assert.match(agent, /name: "run_code"/);
  assert.match(agent, /name: "call_external_api"/);
  assert.match(agent, /Number\.isInteger\(result\?\.exitCode\) && result\.exitCode !== 0/);
});

test("DHARM code workspace never evaluates user code inside the app server", async () => {
  const module = await readFile(new URL("../lib/dharm-capabilities.mjs", import.meta.url), "utf8");
  assert.match(module, /https:\/\/wandbox\.org\/api/);
  assert.doesNotMatch(module, /\beval\s*\(|new Function\s*\(/);
  assert.match(module, /AbortSignal\.timeout\(12_000\)/);
  assert.match(module, /Only Python and JavaScript/);
});

test("DHARM external API connectors require allowlisted HTTPS GET endpoints and server-side tokens", async () => {
  const module = await readFile(new URL("../lib/dharm-capabilities.mjs", import.meta.url), "utf8");
  assert.match(module, /allowedPaths/);
  assert.match(module, /method: "GET"/);
  assert.match(module, /Authorization: "Bearer " \+ token/);
  assert.match(module, /redirect: "error"/);
  assert.match(module, /safeHttpsUrl/);
  assert.match(module, /open-meteo/);
  assert.match(module, /BUILTIN_CONNECTORS/);
});

test("DHARM deterministic identity answers never reuse ORION creator copy", async () => {
  const chat = await readFile(new URL("../app/api/chat/route.js", import.meta.url), "utf8");
  const agent = await readFile(new URL("../app/api/agent/route.js", import.meta.url), "utf8");
  const metadata = await readFile(new URL("../app/dharm/page.jsx", import.meta.url), "utf8");
  assert.match(chat, /brand === "DHARM AI"[\s\S]*?DHARM AI को Dharmraj Jat ने बनाया और विकसित किया है/);
  assert.match(agent, /brand === "DHARM AI"[\s\S]*?DHARM AI को Dharmraj Jat ने बनाया और विकसित किया है/);
  assert.doesNotMatch(metadata, /powering ORION AI/i);
});

test("Agent uses an explicitly opted-in Gemini Free Tier fallback without enabling paid billing", async () => {
  const agent = await readFile(new URL("../app/api/agent/route.js", import.meta.url), "utf8");
  const provider = await readFile(new URL("../lib/orion-agent-provider.mjs", import.meta.url), "utf8");
  const env = await readFile(new URL("../.env.example", import.meta.url), "utf8");
  assert.match(agent, /GEMINI_AGENT_FREE_TIER === "true"/);
  assert.match(provider, /generativelanguage\.googleapis\.com\/v1beta\/openai\/chat\/completions/);
  assert.match(agent, /callGroqModel[\s\S]*?callGeminiCompatibleModel/);
  assert.match(provider, /thought_signature/);
  assert.match(provider, /RETRYABLE_HTTP_STATUSES/);
  assert.match(provider, /NON_RETRYABLE_HTTP_STATUSES/);
  assert.match(env, /GEMINI_AGENT_FREE_TIER=false/);
  assert.match(env, /billing disabled/);
});
