import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const manifest = JSON.parse(await readFile(new URL("../public/manifest.json", import.meta.url), "utf8"));
const serviceWorker = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
const layout = await readFile(new URL("../app/layout.js", import.meta.url), "utf8");
const dharmLayout = await readFile(new URL("../app/dharm/layout.jsx", import.meta.url), "utf8");
const home = await readFile(new URL("../app/page.js", import.meta.url), "utf8");
const orionLayout = await readFile(new URL("../app/orion/layout.js", import.meta.url), "utf8");
const orionManifest = JSON.parse(await readFile(new URL("../public/orion-manifest.webmanifest", import.meta.url), "utf8"));
const orionPage = await readFile(new URL("../app/orion/page.jsx", import.meta.url), "utf8");

test("root PWA manifest identifies DHARM AI and uses its icon", () => {
  assert.equal(manifest.name, "DHARM AI");
  assert.equal(manifest.start_url, "/dharm/");
  assert.equal(manifest.scope, "/dharm/");
  assert.equal(manifest.display, "standalone");
  assert.ok(manifest.icons.some((icon) => icon.src === "/dharm-icon.svg" && icon.sizes === "any"));
});

test("DHARM route uses the deployed root manifest URL", () => {
  assert.match(dharmLayout, /manifest: "\/manifest\.json"/);
  assert.doesNotMatch(dharmLayout, /manifest\.webmanifest/);
});

test("ORION retains a separate install manifest and app route", () => {
  assert.match(orionLayout, /manifest: "\/orion-manifest\.webmanifest"/);
  assert.equal(orionManifest.name, "ORION AI");
  assert.equal(orionManifest.start_url, "/orion/");
  assert.match(orionPage, /extractSources\(message\.content\)/);
  assert.match(orionPage, /Sources & references/);
});

test("default homepage routes users into the DHARM AI product", () => {
  assert.match(home, /redirect\("\/dharm\/"\)/);
  assert.match(layout, /title: "DHARM AI"/);
  assert.match(layout, /applicationName: "DHARM AI"/);
});

test("PWA service worker never caches API responses", () => {
  assert.match(serviceWorker, /url\.pathname\.startsWith\("\/api\/"\)/);
  assert.match(serviceWorker, /request\.method !== "GET"/);
});

test("application registers the service worker", () => {
  assert.match(layout, /PwaRegister/);
});

test("DHARM home keeps the functional chat shell with responsive glass styling and India time", async () => {
  const home = await readFile(new URL("../app/dharm/galaxy-home.jsx", import.meta.url), "utf8");
  const styles = await readFile(new URL("../app/dharm/galaxy-home.css", import.meta.url), "utf8");
  assert.match(home, /<DharmGalaxyHome\s*\/>|export default function DharmGalaxyHome/);
  assert.match(home, /timeZone: "Asia\/Kolkata"/);
  assert.match(home, /dc-time-card/);
  assert.match(home, /नमस्ते! मैं DHARM AI हूँ।/);
  assert.match(styles, /backdrop-filter:\s*blur\(20px\)/);
  assert.match(styles, /@media \(max-width: 760px\)/);
  assert.match(styles, /dc-welcome:before/);
});


test("DHARM markdown renderer keeps explicit breaks and responsive table sizing", async () => {
  const renderer = await readFile(new URL("../app/dharm/experience/markdown-message.jsx", import.meta.url), "utf8");
  const styles = await readFile(new URL("../app/dharm/galaxy-home.css", import.meta.url), "utf8");
  assert.ok(renderer.includes("<br\\s*\\/?>"));
  assert.ok(renderer.includes("return <br key={key}/>;"));
  assert.ok(styles.includes("table-layout: fixed;"));
  assert.ok(styles.includes("width: 28%;"));
});


test("DHARM markdown tables use column-count-specific widths on mobile", async () => {
  const renderer = await readFile(new URL("../app/dharm/experience/markdown-message.jsx", import.meta.url), "utf8");
  const styles = await readFile(new URL("../app/dharm/galaxy-home.css", import.meta.url), "utf8");
  assert.ok(renderer.includes('dx-markdown-table-cols-" + headers.length'));
  assert.ok(styles.includes("min-width: 520px;"));
  assert.ok(styles.includes("dx-markdown-table-cols-3"));
  assert.ok(styles.includes("width: 25%;"));
  assert.ok(styles.includes("width: 22%;"));
  assert.ok(styles.includes("width: 53%;"));
  assert.ok(styles.includes("overflow-y: hidden;"));
  assert.ok(renderer.includes("data-label={headers[n]}"));
  assert.ok(styles.includes("width: auto !important;"));
  assert.ok(styles.includes("display: block;"));
  assert.ok(styles.includes("margin: 0 0 5px;"));
  assert.ok(styles.includes("overflow: visible;"));
});


test("DHARM chat provides a safe retry action after a connection failure", async () => {
  const home = await readFile(new URL("../app/dharm/galaxy-home.jsx", import.meta.url), "utf8");
  assert.ok(home.includes("const [retryMessage, setRetryMessage] = useState(\"\");"));
  assert.ok(home.includes("const baseMessages = retry ? (chat?.messages || []).slice(0, -2)"));
  assert.ok(home.includes("setRetryMessage(message);"));
  assert.ok(home.includes("sendMessage(retryMessage, true)"));
  assert.ok(home.includes("Retry Agent task"));
  assert.ok(home.includes("/api/v1/agents/runs/"));
  assert.ok(home.includes("x-dharm-agent-run-id"));
  assert.ok(home.includes("Stop Agent task"));
  assert.ok(home.includes("कनेक्शन बीच में टूट गया। इंटरनेट जाँचें और फिर से कोशिश करें।"));
});
