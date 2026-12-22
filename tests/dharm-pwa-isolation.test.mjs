import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const dharmWorker = await readFile(new URL("../public/dharm/sw.js", import.meta.url), "utf8");
const dharmRegister = await readFile(new URL("../app/dharm/pwa-register.jsx", import.meta.url), "utf8");
const rootRegister = await readFile(new URL("../app/pwa-register.jsx", import.meta.url), "utf8");
const dharmLayout = await readFile(new URL("../app/dharm/layout.jsx", import.meta.url), "utf8");
const orionWorker = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
const manifest = JSON.parse(await readFile(new URL("../public/manifest.json", import.meta.url), "utf8"));

test("DHARM manifest and registration are confined to /dharm/", () => {
  assert.equal(manifest.start_url, "/dharm/");
  assert.equal(manifest.scope, "/dharm/");
  assert.match(dharmRegister, /register\("\/dharm\/sw\.js", \{ scope: "\/dharm\/" \}\)/);
  assert.match(dharmLayout, /DharmPwaRegister/);
});

test("DHARM worker uses a separate cache and excludes API and Next assets", () => {
  assert.match(dharmWorker, /dharm-ai-shell-v1/);
  assert.match(dharmWorker, /url\.origin !== self\.location\.origin/);
  assert.match(dharmWorker, /url\.pathname\.startsWith\("\/api\/"\)/);
  assert.match(dharmWorker, /url\.pathname\.startsWith\("\/_next\/"\)/);
});

test("DHARM worker never caches private or personalized HTML", () => {
  assert.match(dharmWorker, /private\|no-store\|no-cache/);
  assert.match(dharmWorker, /response\.headers\.get\("set-cookie"\) === null/);
  assert.match(dharmWorker, /url\.pathname === "\/dharm\/"/);
});

test("ORION root PWA does not register on DHARM routes and worker bypasses DHARM", () => {
  assert.match(rootRegister, /window\.location\.pathname\.startsWith\("\/dharm\/"\)/);
  assert.match(rootRegister, /register\("\/sw\.js"\)/);
  assert.match(orionWorker, /url\.pathname === "\/dharm" \|\| url\.pathname\.startsWith\("\/dharm\/"\)/);
});
