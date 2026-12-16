import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.DHARM_UI_URL || "http://127.0.0.1:3000";
const browser = await chromium.launch({ headless: true });
const results = [];

try {
  // Verify the public entry point, preserve the legacy ORION app, and keep PWA identities separate.
  const landing = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await landing.goto(base + "/", { waitUntil: "networkidle" });
  await landing.waitForURL((url) => url.pathname === "/dharm" || url.pathname === "/dharm/");
  await landing.getByRole("heading", { name: "Welcome to DHARM AI" }).waitFor();
  await landing.locator(".poster-app").waitFor();
  assert.match(await landing.title(), /DHARM AI/i);

  const dharmManifestResponse = await landing.request.get(base + "/manifest.json");
  assert.equal(dharmManifestResponse.status(), 200);
  assert.equal((await dharmManifestResponse.json()).name, "DHARM AI");

  await landing.goto(base + "/orion/", { waitUntil: "networkidle" });
  await landing.getByRole("heading", { name: /Welcome to ORION AI/ }).waitFor();
  assert.equal(await landing.title(), "ORION AI");

  const orionManifestResponse = await landing.request.get(base + "/orion-manifest.webmanifest");
  assert.equal(orionManifestResponse.status(), 200);
  assert.equal((await orionManifestResponse.json()).name, "ORION AI");
  results.push({ routes: "PASS", rootBrand: "DHARM AI", preservedOrion: "PASS", separatePwaManifests: "PASS" });
  await landing.close();

  for (const viewport of [{ width: 360, height: 800 }, { width: 390, height: 844 }, { width: 768, height: 1024 }]) {
    const page = await browser.newPage({ viewport });
    await page.route("**/api/dharm/capabilities", (route) => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ capabilities: {
        text_chat: { status: "configured" },
        web_research: { status: "enabled_with_provider_fallback" },
        interactive_browser: { status: "not_enabled" },
      } }),
    }));
    await page.route("**/api/workspace/files", (route) => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ files: [], quota: { maxFiles: 100, maxTotalBytes: 52428800, maxFileBytes: 10485760 } }),
    }));
    await page.route("**/api/dharm/chat", (route) => route.fulfill({
      status: 200,
      contentType: "text/event-stream; charset=utf-8",
      body: 'data: {"choices":[{"delta":{"content":"DHARM smoke reply"}}]}\n\ndata: [DONE]\n\n',
    }));
    await page.goto(base + "/dharm/", { waitUntil: "networkidle" });
    await page.getByRole("heading", { name: "Welcome to DHARM AI" }).waitFor();
    for (const label of ["AGI Agent", "Real-time News", "Project Builder", "Workspace", "Memory", "Galaxy Center", "Holographic UI", "Web Research", "Cloud Browser", "Multi-Tool Agent"]) {
      await page.getByText(label, { exact: true }).first().waitFor();
    }
    await page.locator(".poster-mic").waitFor();
    await page.getByRole("textbox", { name: "Message DHARM AI" }).fill("Run the mobile chat smoke test");
    await page.getByRole("button", { name: "Send message" }).click();
    await page.getByText("DHARM smoke reply", { exact: true }).waitFor();
    await page.waitForFunction(() => {
      const history = JSON.parse(localStorage.getItem("dharm-ai:chat-history:v1") || "[]");
      return history.some((message) => message.content === "DHARM smoke reply");
    });
    await page.reload({ waitUntil: "networkidle" });
    await page.getByText("DHARM smoke reply", { exact: true }).waitFor();
    const chatMetrics = await page.evaluate(() => ({
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
    }));
    assert.ok(chatMetrics.scrollWidth <= chatMetrics.width + 1, "DHARM holographic dashboard must not overflow horizontally at " + viewport.width + "px: " + JSON.stringify(chatMetrics));
    assert.ok(chatMetrics.bodyScrollWidth <= chatMetrics.width + 1, "DHARM dashboard body must not overflow horizontally");
    await page.locator('.poster-feature[href="/dharm/workspace"]').first().click();
    await page.waitForURL("**/dharm/workspace");
    await page.getByRole("heading", { name: "My private files" }).waitFor();
    const workspaceMetrics = await page.evaluate(() => ({
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
    }));
    assert.ok(workspaceMetrics.scrollWidth <= workspaceMetrics.width + 1, "DHARM workspace must not overflow horizontally at " + viewport.width + "px: " + JSON.stringify(workspaceMetrics));
    assert.ok(workspaceMetrics.bodyScrollWidth <= workspaceMetrics.width + 1, "DHARM workspace body must not overflow horizontally");
    results.push({ viewport: viewport.width + "x" + viewport.height, posterDashboard: "PASS", workspace: "PASS", horizontalOverflow: false });
    await page.close();
  }
  console.log(JSON.stringify({ status: "passed", results }, null, 2));
} finally {
  await browser.close();
}
