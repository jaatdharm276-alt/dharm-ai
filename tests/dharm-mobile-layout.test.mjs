import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("DHARM mobile code blocks wrap long lines inside the message column", async () => {
  const css = await readFile(new URL("../app/dharm/galaxy-home.css", import.meta.url), "utf8");
  assert.match(css, /\.dc-assistant-content \.dx-code-block[\s\S]*?white-space:\s*pre-wrap/);
  assert.match(css, /\.dc-assistant-content \.dx-code-block[\s\S]*?overflow-wrap:\s*anywhere/);
  assert.match(css, /\.dc-assistant-content \.dx-code-block code\s*\{[\s\S]*?white-space:\s*inherit/);
});

test("DHARM mobile message pane reserves safe-area-aware reading space below the last message", async () => {
  const css = await readFile(new URL("../app/dharm/galaxy-home.css", import.meta.url), "utf8");
  assert.match(css, /\.dc-messages\s*\{[\s\S]*?padding-bottom:\s*calc\(190px \+ env\(safe-area-inset-bottom, 0px\)\) !important/);
  assert.match(css, /scroll-padding-bottom:\s*calc\(190px \+ env\(safe-area-inset-bottom, 0px\)\) !important/);
});

test("mobile layout fix does not alter the glowing composer or its controls", async () => {
  const css = await readFile(new URL("../app/dharm/galaxy-home.css", import.meta.url), "utf8");
  const marker = "/* Mobile content safety pass.";
  const fix = css.slice(css.lastIndexOf(marker));
  assert.ok(fix.startsWith(marker));
  assert.doesNotMatch(fix, /(^|\n)\s*\.dc-(?:compose-area|composer|mic|send)\s*[{,]/m);
});

test("message content remains shrinkable and Hindi-friendly on narrow screens", async () => {
  const css = await readFile(new URL("../app/dharm/galaxy-home.css", import.meta.url), "utf8");
  assert.match(css, /\.dc-assistant-content,\s*\.dc-assistant-content \.dx-markdown,\s*\.dc-assistant-content \.dx-markdown p,\s*\.dc-assistant-content \.dx-markdown li\s*\{[\s\S]*?overflow-wrap:\s*anywhere;[\s\S]*?word-break:\s*normal;/);
});
