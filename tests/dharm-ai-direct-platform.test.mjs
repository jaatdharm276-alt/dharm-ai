import test from "node:test";
import assert from "node:assert/strict";

const repo = "https://github.com/jaatdharm276-alt/dharm-ai";

test("DHARM direct chat is a separate public route sharing the chat handler", async () => {
  const route = await import("../app/api/dharm/chat/route.js");
  assert.equal(route.runtime, "nodejs");
  assert.equal(route.dynamic, "force-dynamic");
  assert.equal(typeof route.POST, "function");
});

test("direct chat page is branded independently from ORION AI", async () => {
  const { readFile } = await import("node:fs/promises");
  const page = await readFile(new URL("../app/dharm/dharm-chat.jsx", import.meta.url), "utf8");
  assert.match(page, /DHARM AI/);
  assert.match(page, /\/api\/dharm\/chat/);
  assert.match(page, /ORION AI/);
});

test("shared chat handler selects DHARM identity from the server route, not request body", async () => {
  const { readFile } = await import("node:fs/promises");
  const route = await readFile(new URL("../app/api/chat/route.js", import.meta.url), "utf8");
  assert.match(route, /pathname\.startsWith\("\/api\/dharm\/"\)/);
  assert.match(route, /handleChatRequest\(body, request\.signal, brand\)/);
  assert.match(route, /replaceAll\(CURRENT_BRAND, "DHARM AI"\)/);
});
