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
  assert.match(agent, /brand === "DHARM AI" \? TOOL_DEFINITIONS\.filter/);
  assert.match(agent, /prepare_browser_command/);
  assert.match(agent, /context\.brand !== "DHARM AI"/);
});
test("capability registry reports unavailable features honestly", () => {
  const registry = getDharmCapabilityRegistry();
  assert.equal(registry.code_workspace.status, "not_enabled");
  assert.equal(registry.external_api_connectors.status, "not_configured");
  assert.equal(registry.interactive_browser.status, "not_enabled");
  assert.equal(registry.identity_isolation.status, "enabled");
});
