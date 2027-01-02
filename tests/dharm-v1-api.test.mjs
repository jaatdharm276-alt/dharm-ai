import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const chat = await readFile(new URL("../app/api/v1/chat/completions/route.js", import.meta.url), "utf8");
const agents = await readFile(new URL("../app/api/v1/agents/runs/route.js", import.meta.url), "utf8");
const capabilities = await readFile(new URL("../app/api/v1/capabilities/route.js", import.meta.url), "utf8");
const chatHandler = await readFile(new URL("../app/api/chat/route.js", import.meta.url), "utf8");
const agentHandler = await readFile(new URL("../app/api/agent/route.js", import.meta.url), "utf8");

test("versioned Chat API delegates to the existing DHARM Chat handler", () => {
  assert.match(chat, /export \\{ POST \\} from "\\.\\.\\/\\.\\.\\/\\.\\.\\/dharm\\/chat\\/route\\.js"/);
  assert.match(chatHandler, /requestPath\\.startsWith\\("\\/api\\/v1\\/"\\)/);
});

test("versioned Agent API exposes run creation and authorized status", () => {
  assert.match(agents, /export \\{ POST \\} from "\\.\\.\\/\\.\\.\\/\\.\\.\\/dharm\\/agent\\/route\\.js"/);
  assert.match(agents, /export \\{ GET \\} from "\\.\\.\\/\\.\\.\\/\\.\\.\\/dharm\\/agent\\/runs\\/route\\.js"/);
  assert.match(agentHandler, /requestPath\\.startsWith\\("\\/api\\/v1\\/"\\)/);
});

test("versioned capabilities API delegates to server-derived capability status", () => {
  assert.match(capabilities, /export \\{ GET \\} from "\\.\\.\\/\\.\\.\\/dharm\\/capabilities\\/route\\.js"/);
});
