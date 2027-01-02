import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.DHARM_UI_URL || "http://127.0.0.1:3000";
const browser = await chromium.launch({ headless: true });
const results = [];

try {
  const landing = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await landing.goto(base + "/", { waitUntil: "domcontentloaded" });
  await landing.waitForURL((url) => url.pathname === "/dharm" || url.pathname === "/dharm/");
  const dharmResponse = await landing.goto(base + "/dharm/", { waitUntil: "domcontentloaded" });
  const dharmCsp = dharmResponse.headers()["content-security-policy"] || "";
  assert.match(dharmCsp, /script-src[^;]*'nonce-[A-Za-z0-9+/]+=*'[^;]*'strict-dynamic'/, "DHARM response must enforce nonce-based strict script CSP");
  assert.doesNotMatch(dharmCsp, /script-src[^;]*unsafe-inline|script-src[^;]*unsafe-eval/, "Production script CSP must not allow unsafe inline/eval");
  const nonce = dharmCsp.match(/'nonce-([^']+)'/)?.[1];
  assert.ok(nonce, "A per-response CSP nonce must be present");
  const renderedNonces = await landing.locator("script[nonce]").evaluateAll(nodes => nodes.map(node => node.nonce));
  assert.ok(renderedNonces.length > 0 && renderedNonces.every(value => value === nonce), "Next.js scripts must carry the response CSP nonce");
  const secondResponse = await landing.reload({ waitUntil: "domcontentloaded" });
  const secondNonce = (secondResponse.headers()["content-security-policy"] || "").match(/'nonce-([^']+)'/)?.[1];
  assert.ok(secondNonce && secondNonce !== nonce, "CSP nonce must rotate on every document response");
  await landing.waitForFunction(async () => {
    const registration = await navigator.serviceWorker.getRegistration("/dharm/");
    return Boolean(registration?.active && registration.scope.endsWith("/dharm/") && registration.active.scriptURL.endsWith("/dharm/sw.js"));
  }, { timeout: 10000 });
  await landing.getByRole("heading", { name: /नमस्ते! मैं DHARM AI हूँ।/ }).waitFor();
  assert.match(await landing.title(), /DHARM AI/i);
  const dharmManifestResponse = await landing.request.get(base + "/manifest.json");
  assert.equal(dharmManifestResponse.status(), 200);
  assert.equal((await dharmManifestResponse.json()).name, "DHARM AI");

  await landing.goto(base + "/orion/", { waitUntil: "domcontentloaded" });
  await landing.getByRole("heading", { name: /Welcome to ORION AI/ }).waitFor();
  assert.equal(await landing.title(), "ORION AI");
  await landing.waitForFunction(async () => {
    const registration = await navigator.serviceWorker.getRegistration("/");
    return Boolean(registration?.active && registration.scope === location.origin + "/" && registration.active.scriptURL.endsWith("/sw.js"));
  }, { timeout: 10000 });
  const orionManifestResponse = await landing.request.get(base + "/orion-manifest.webmanifest");
  assert.equal(orionManifestResponse.status(), 200);
  assert.equal((await orionManifestResponse.json()).name, "ORION AI");
  results.push({ routes: "PASS", rootBrand: "DHARM AI", preservedOrion: "PASS", separatePwaManifests: "PASS" });
  await landing.close();

  for (const viewport of [{ width: 360, height: 800 }, { width: 390, height: 844 }, { width: 768, height: 1024 }]) {
    const page = await browser.newPage({ viewport });
    await page.addInitScript(() => {
      const content = "यह mobile scroll regression test का लंबा message है। ".repeat(18);
      const messages = Array.from({ length: 18 }, (_, i) => ({
        role: i % 2 ? "assistant" : "user",
        content: content + " Message " + i,
      }));
      localStorage.setItem("dharm-ai:chat-history:v1", JSON.stringify(messages));
    });
    await page.goto(base + "/dharm/", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Start voice input" }).waitFor();
    await page.locator(".dc-composer-footer").waitFor({ state: "hidden" });
    const composerStyle = await page.locator(".dc-composer textarea").evaluate(el => getComputedStyle(el).resize);
    assert.equal(composerStyle, "none", "Composer textarea resize handle must be hidden");
    assert.equal(await page.getByRole("group", { name: "Response mode" }).count(), 1, "Chat and Agent mode selector must be visible");
    assert.equal(await page.getByRole("button", { name: "Chat Mode" }).getAttribute("aria-pressed"), "true", "Chat Mode must be active by default");
    assert.equal(await page.getByRole("button", { name: "Agent Mode" }).getAttribute("aria-pressed"), "false", "Agent Mode must be visibly inactive by default");
    assert.equal(await page.getByText("Read replies aloud", { exact: true }).count(), 0, "Read-aloud control must be removed");
    await page.getByRole("button", { name: "New chat" }).waitFor();
    await page.getByRole("button", { name: "Open sidebar" }).click();
    await page.locator(".dc-drawer.open").waitFor();
    await page.getByRole("button", { name: "Customize" }).click();
    await page.getByRole("dialog").getByRole("heading", { name: "Customize" }).waitFor();
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    await page.getByRole("button", { name: "Chat options" }).click();
    await page.getByRole("menuitem", { name: /Share/ }).waitFor();
    await page.getByRole("menuitem", { name: /Find in chat/ }).click();
    await page.getByRole("dialog").getByRole("heading", { name: "Find in chat" }).waitFor();
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    const pane = page.locator(".dc-messages");
    await pane.waitFor();
    const before = await pane.evaluate(el => ({
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight,
      scrollTop: el.scrollTop,
    }));
    assert.ok(before.scrollHeight > before.clientHeight, "Chat messages must have an independently scrollable viewport: " + JSON.stringify(before));
    await pane.evaluate(el => { el.scrollTop = el.scrollHeight; });
    const after = await pane.evaluate(el => ({ scrollTop: el.scrollTop, maxScroll: el.scrollHeight - el.clientHeight }));
    assert.ok(after.scrollTop > 0, "Chat message pane must scroll vertically");
    assert.ok(after.maxScroll > 0, "Chat message pane must have vertical overflow");
    const composerVisible = await page.locator(".dc-compose-area").isVisible();
    assert.equal(composerVisible, true, "Composer must remain visible while messages scroll");
    const metrics = await page.evaluate(() => ({
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
    }));
    assert.ok(metrics.scrollWidth <= metrics.width + 1, "DHARM chat must not overflow horizontally at " + viewport.width + "px: " + JSON.stringify(metrics));
    assert.ok(metrics.bodyScrollWidth <= metrics.width + 1, "DHARM chat body must not overflow horizontally");
    results.push({ viewport: viewport.width + "x" + viewport.height, chat: "PASS", verticalMessageScroll: "PASS", composerVisible: true, horizontalOverflow: false });
    await page.close();
  }

  // Exercise the active chat's durable Agent failure -> retry UI against
  // deterministic mocked SSE responses; the database lifecycle itself is
  // covered by the authenticated PostgreSQL E2E workflow.
  {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const parentRunId = "11111111-1111-4111-8111-111111111111";
    const childRunId = "22222222-2222-4222-8222-222222222222";
    let retryRequest = null;
    const sse = events => events.map(event => "data: " + JSON.stringify(event) + "\n\n").join("") + "data: [DONE]\n\n";
    await page.route("**/api/dharm/agent", async route => {
      await route.fulfill({
        status: 200,
        headers: { "content-type": "text/event-stream", "x-dharm-agent-run-id": parentRunId },
        body: sse([
          { dharm_task: { runId: parentRunId, state: "created", durable: true } },
          { dharm_task: { runId: parentRunId, state: "running", durable: true } },
          { dharm_task: { runId: parentRunId, state: "failed", durable: true } },
          { choices: [{ delta: { content: "Agent task failed safely." } }] },
        ]),
      });
    });
    await page.route("**/api/v1/agents/runs/*/retry", async route => {
      retryRequest = {
        url: route.request().url(),
        body: route.request().postDataJSON(),
      };
      await route.fulfill({
        status: 200,
        headers: { "content-type": "text/event-stream", "x-dharm-agent-run-id": childRunId },
        body: sse([
          { dharm_task: { runId: childRunId, state: "created", durable: true } },
          { dharm_task: { runId: childRunId, state: "running", durable: true } },
          { dharm_task: { runId: childRunId, state: "verifying", durable: true } },
          { dharm_task: { runId: childRunId, state: "completed", durable: true } },
          { choices: [{ delta: { content: "Agent retry completed." } }] },
        ]),
      });
    });
    await page.goto(base + "/dharm/", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Agent Mode" }).click();
    assert.equal(await page.getByRole("button", { name: "Agent Mode" }).getAttribute("aria-pressed"), "true");
    const composer = page.getByRole("textbox", { name: "Message DHARM AI" });
    await composer.fill("Run a bounded Agent task");
    await page.getByRole("button", { name: "Send message" }).click();
    await page.getByRole("button", { name: "Retry Agent task" }).waitFor({ state: "visible" });
    await page.getByRole("button", { name: "Retry Agent task" }).click();
    await page.getByText("Agent retry completed.", { exact: false }).waitFor({ state: "visible" });
    assert.ok(retryRequest, "Retry UI must call the durable retry endpoint");
    assert.ok(retryRequest.url.includes(parentRunId), "Retry request must be bound to the failed parent run");
    assert.equal(retryRequest.body.message, "Run a bounded Agent task");
    assert.equal(retryRequest.body.taskMode, "agent");
    assert.equal(await page.getByRole("button", { name: "Retry Agent task" }).count(), 0, "Successful retry must clear the retry action");
    results.push({ agentMode: "PASS", durableFailure: "PASS", retryResubmission: "PASS", parentRunBinding: "PASS" });
    await page.close();
  }


  // Stop is available immediately for Agent work and aborts a request even
  // before the server has returned its durable run ID.
  {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.route("**/api/dharm/agent", async route => {
      try {
        await new Promise(resolve => setTimeout(resolve, 8000));
        await route.fulfill({
          status: 200,
          headers: { "content-type": "text/event-stream" },
          body: "data: [DONE]\\n\\n",
        });
      } catch { /* The browser request is expected to be aborted by Stop. */ }
    });
    await page.goto(base + "/dharm/", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Agent Mode" }).click();
    await page.getByRole("textbox", { name: "Message DHARM AI" }).fill("Stop this Agent task");
    await page.getByRole("button", { name: "Send message" }).click();
    await page.getByRole("button", { name: "Stop Agent task" }).waitFor({ state: "visible" });
    await page.getByRole("button", { name: "Stop Agent task" }).click();
    await page.getByRole("button", { name: "Stop Agent task" }).waitFor({ state: "hidden" });
    assert.equal(await page.getByRole("button", { name: "Send message" }).isEnabled(), false, "Empty composer must remain non-submittable after stop");
    assert.equal(await page.getByRole("textbox", { name: "Message DHARM AI" }).isEnabled(), true, "Composer must unlock after stopping Agent work");
    results.push({ agentStopControl: "PASS", requestAbort: "PASS", composerRecovered: "PASS" });
    await page.close();
  }

  console.log(JSON.stringify({ status: "passed", results }, null, 2));
} finally {
  await browser.close();
}
