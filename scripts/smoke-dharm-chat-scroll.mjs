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
    await page.addInitScript(() => {
      const longText = "यह पुरानी बातचीत का संदेश है। ".repeat(24);
      const history = Array.from({ length: 24 }, (_, index) => ({
        role: index % 2 === 0 ? "user" : "assistant",
        content: longText + " Message " + (index + 1),
      }));
      localStorage.setItem("dharm-ai:chat-history:v1", JSON.stringify(history));
    });

    await page.route("**/api/dharm/capabilities", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ capabilities: {} }) })
    );
    await page.route("**/api/dharm/chat", (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/event-stream",
        headers: { "cache-control": "no-cache" },
        body: [
          "data: " + JSON.stringify({ choices: [{ delta: { content: "यह test response है। " } }] }),
          "",
          "data: " + JSON.stringify({ choices: [{ delta: { content: "यह streaming के बाद आया दूसरा भाग है।" } }] }),
          "",
          "data: [DONE]",
          "",
        ].join("\n"),
      })
    );

    await page.goto(base + "/dharm/", { waitUntil: "domcontentloaded" });
    await page.locator(".dharm-thread").waitFor();
    const metrics = await page.evaluate(() => ({
      height: document.documentElement.clientHeight,
      scrollHeight: document.documentElement.scrollHeight,
      scrollY: window.scrollY,
    }));
    assert.ok(metrics.scrollHeight > metrics.height, "Conversation should overflow vertically at " + viewport.width + "px: " + JSON.stringify(metrics));

    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
    await page.waitForTimeout(100);
    const bottom = await page.evaluate(() => ({
      y: window.scrollY,
      max: document.documentElement.scrollHeight - window.innerHeight,
    }));
    assert.ok(bottom.y > 0 && bottom.max > 0, "Should reach bottom of conversation at " + viewport.width + "px");

    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await page.waitForTimeout(120);
    const manualPosition = await page.evaluate(() => window.scrollY);
    assert.ok(manualPosition <= 2, "User must be able to scroll back to the top of older messages");

    const composer = page.getByRole("textbox", { name: "Message DHARM AI" });
    await composer.fill("Please test scroll behavior");
    await page.getByRole("button", { name: "Send message" }).click();
    await page.getByText("यह test response है।", { exact: false }).waitFor();
    await page.waitForTimeout(150);
    const afterResponse = await page.evaluate(() => ({
      y: window.scrollY,
      max: document.documentElement.scrollHeight - window.innerHeight,
    }));
    assert.ok(afterResponse.max > 0, "Conversation should remain scrollable after a streamed response");
    assert.ok(
      afterResponse.y <= manualPosition + 8,
      "Manual upward scroll must not be forced to the bottom after response: before=" + manualPosition + ", after=" + afterResponse.y + ", max=" + afterResponse.max
    );

    assert.equal(await composer.isVisible(), true, "Composer must remain available after scrolling");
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
