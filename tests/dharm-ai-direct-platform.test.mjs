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
