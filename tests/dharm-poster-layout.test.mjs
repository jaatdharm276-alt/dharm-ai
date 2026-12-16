import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("DHARM root route renders the holographic poster dashboard, not the legacy white chat", async () => {
  const route = await readFile(new URL("../app/dharm/page.jsx", import.meta.url), "utf8");
  assert.match(route, /DharmExperience/);
  assert.doesNotMatch(route, /DharmChat/);
});

test("poster dashboard contains the reference layout's left and right capability rails", async () => {
  const page = await readFile(new URL("../app/dharm/experience/experience.jsx", import.meta.url), "utf8");
  for (const label of ["AGI Agent", "Real-time News", "Project Builder", "Workspace", "Memory", "Galaxy Center", "Holographic UI", "Web Research", "Cloud Browser", "Multi-Tool Agent"]) {
    assert.ok(page.includes(label), "Missing poster panel: " + label);
  }
  assert.match(page, /poster-left/);
  assert.match(page, /poster-main-panel/);
  assert.match(page, /poster-right/);
  assert.match(page, /Namaste|नमस्ते/);
  assert.match(page, /Bhagavad Gita/);
  assert.match(page, /Powered by/);
  assert.match(page, /Dharmraj jat/);
});

test("poster chat remains connected to the real DHARM chat and agent streaming endpoints", async () => {
  const page = await readFile(new URL("../app/dharm/experience/experience.jsx", import.meta.url), "utf8");
  assert.match(page, /fetch\(requestedMode === "agent" \? "\/api\/dharm\/agent" : "\/api\/dharm\/chat"/);
  assert.match(page, /response\.body\.getReader\(\)/);
  assert.match(page, /SpeechRecognition/);
  assert.match(page, /speechSynthesis/);
  assert.match(page, /localStorage/);
});

test("chat history loads before persistence can overwrite saved conversations", async () => {
  const page = await readFile(new URL("../app/dharm/experience/experience.jsx", import.meta.url), "utf8");
  assert.match(page, /const \[historyLoaded, setHistoryLoaded\] = useState\(false\)/);
  assert.match(page, /finally \{\s*setHistoryLoaded\(true\)/);
  assert.match(page, /if \(!historyLoaded\) return/);
});

test("chat auto-scroll follows the message pane, not unrelated page scrolling", async () => {
  const page = await readFile(new URL("../app/dharm/experience/experience.jsx", import.meta.url), "utf8");
  assert.match(page, /const messagesRef = useRef\(null\)/);
  assert.match(page, /container\.scrollHeight - container\.scrollTop - container\.clientHeight/);
  assert.match(page, /className="poster-messages" ref=\{messagesRef\}/);
});

test("cloud browser is not falsely presented as enabled before security isolation is ready", async () => {
  const page = await readFile(new URL("../app/dharm/experience/experience.jsx", import.meta.url), "utf8");
  assert.match(page, /interactive_browser\?\.status === "enabled"/);
  assert.match(page, /disabled: true/);
  assert.match(page, /Not enabled · security pending/);
});

test("poster layout has holographic glass panels and a mobile-specific responsive composition", async () => {
  const css = await readFile(new URL("../app/dharm/experience/experience.css", import.meta.url), "utf8");
  assert.match(css, /backdrop-filter:blur/);
  assert.match(css, /box-shadow:0 0 24px/);
  assert.match(css, /grid-template-columns:minmax\(145px,205px\)/);
  assert.match(css, /@media\(max-width:760px\)/);
  assert.match(css, /prefers-reduced-motion/);
});
