import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = process.env.DHARM_UI_URL || "http://127.0.0.1:3000";
const browser = await chromium.launch({ headless: true });
const results = [];

try {
  for (const viewport of [
    { width: 360, height: 800 },
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
  ]) {
    const page = await browser.newPage({ viewport });

    // The current /dharm route is galaxy-home.jsx. It migrates the legacy
    // message array into conversations:v2, then renders messages in .dc-messages.
    await page.addInitScript(() => {
      const longText = "यह पुरानी बातचीत का संदेश है। ".repeat(24);
      const history = Array.from({ length: 24 }, (_, index) => ({
        role: index % 2 === 0 ? "user" : "assistant",
        content: longText + " Message " + (index + 1),
      }));
      localStorage.setItem("dharm-ai:chat-history:v1", JSON.stringify(history));
    });

    let chatRouteHit = false;
    await page.route("**/api/dharm/chat", async (route) => {
      chatRouteHit = true;
      // Keep the request open long enough for the test to manually scroll
      // upward after sending, before the streamed answer starts arriving.
      await new Promise((resolve) => setTimeout(resolve, 900));
      await route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        headers: { "cache-control": "no-cache", connection: "keep-alive" },
        body: [
          "data: " + JSON.stringify({ choices: [{ delta: { content: "यह test response है। " } }] }),
          "",
          "data: " + JSON.stringify({ choices: [{ delta: { content: "यह streaming के बाद आया दूसरा भाग है।" } }] }),
          "",
          "data: [DONE]",
          "",
        ].join("\n"),
      });
    });

    await page.goto(base + "/dharm/", { waitUntil: "domcontentloaded" });
    const pane = page.locator(".dc-messages");
    await pane.waitFor({ state: "visible" });
    await page.locator(".dc-message").first().waitFor({ state: "visible" });

    const initial = await pane.evaluate((el) => ({
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight,
      scrollTop: el.scrollTop,
    }));
    assert.ok(
      initial.scrollHeight > initial.clientHeight,
      "Message pane must overflow vertically at " + viewport.width + "px: " + JSON.stringify(initial)
    );

    // Scroll to the latest message, then back to the oldest message.
    await pane.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    const bottom = await pane.evaluate((el) => ({
      scrollTop: el.scrollTop,
      maxScroll: el.scrollHeight - el.clientHeight,
    }));
    assert.ok(bottom.maxScroll > 0 && bottom.scrollTop > 0, "Must scroll down to latest messages");

    await pane.evaluate((el) => { el.scrollTop = 0; });
    const top = await pane.evaluate((el) => el.scrollTop);
    assert.ok(top <= 2, "Must scroll up to older messages");

    // Submit while at the bottom (normal ChatGPT behavior), then manually
    // scroll upward while the delayed response is pending. New streamed
    // deltas must not steal the user's manually selected scroll position.
    await pane.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    const composer = page.getByRole("textbox", { name: "Message DHARM AI" });
    await composer.fill("नमस्ते");
    await page.getByRole("button", { name: "Send message" }).click();
    await page.getByText("नमस्ते", { exact: true }).waitFor({ state: "visible" });
    assert.equal(chatRouteHit, true, "Ordinary greeting must use the mocked /api/dharm/chat route, not Agent mode");
    await pane.evaluate((el) => { el.scrollTop = 0; });
    const manualPosition = await pane.evaluate((el) => el.scrollTop);
    assert.ok(manualPosition <= 2, "Manual upward scroll should be applied before response");

    await page.getByText("यह test response है।", { exact: false }).waitFor({ state: "visible", timeout: 10000 });
    await page.waitForTimeout(150);
    const afterResponse = await pane.evaluate((el) => ({
      scrollTop: el.scrollTop,
      maxScroll: el.scrollHeight - el.clientHeight,
    }));
    assert.ok(afterResponse.maxScroll > 0, "Conversation must remain scrollable after streamed response");
    assert.ok(
      afterResponse.scrollTop <= manualPosition + 8,
      "Manual upward scroll must be preserved after streamed response: before=" +
        manualPosition + ", after=" + afterResponse.scrollTop + ", max=" + afterResponse.maxScroll
    );

    assert.equal(await page.locator(".dc-compose-area").isVisible(), true, "Composer must remain visible");
    results.push({
      viewport: viewport.width + "x" + viewport.height,
      olderMessagesScrollUp: "PASS",
      scrollDown: "PASS",
      manualScrollPreservedAfterResponse: "PASS",
      composerVisible: "PASS",
    });
    await page.close();
  }

  console.log(JSON.stringify({ status: "passed", results }, null, 2));
} finally {
  await browser.close();
}
