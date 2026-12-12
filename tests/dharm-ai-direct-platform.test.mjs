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
