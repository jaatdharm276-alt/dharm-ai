import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("DHARM experience exposes a real interactive WebGL universe", async () => {
  const world = await readFile(new URL("../app/dharm/experience/universe-world.jsx", import.meta.url), "utf8");
  assert.match(world, /getContext\("webgl"/);
  assert.match(world, /createProgram\(gl\)/);
  assert.match(world, /gl\.drawElements/);
  assert.match(world, /gl\.drawArrays/);
  assert.match(world, /pointerdown/);
  assert.match(world, /pointermove/);
  assert.match(world, /wheel/);
  assert.match(world, /WORLDS/);
  assert.match(world, /function brainGeometry\(\)/);
  assert.match(world, /brainMesh=createMesh\(brainGeometry\(\)/);
  assert.match(world, /drawMesh\(brainMesh/);
  for (const node of ["AGENT", "RESEARCH", "WORKSPACE", "VOICE"]) assert.ok(world.includes(node));
});

test("DHARM home dashboard mounts the WebGL universe and preserves live chat and voice", async () => {
  const page = await readFile(new URL("../app/dharm/experience/experience.jsx", import.meta.url), "utf8");
  assert.match(page, /<UniverseWorld\s*\/>/);
  assert.match(page, /\/api\/dharm\/chat/);
  assert.match(page, /\/api\/dharm\/agent/);
  assert.match(page, /SpeechRecognition/);
  assert.match(page, /speechSynthesis/);
  assert.match(page, /poster-main-panel/);
  assert.match(page, /poster-left/);
  assert.match(page, /poster-right/);
});

test("DHARM home uses the holographic poster design system and mobile layout", async () => {
  const css = await readFile(new URL("../app/dharm/experience/experience.css", import.meta.url), "utf8");
  assert.match(css, /poster-main-panel/);
  assert.match(css, /backdrop-filter:blur/);
  assert.match(css, /poster-star-drift/);
  assert.match(css, /poster-earth/);
  assert.match(css, /poster-culture-card/);
  assert.match(css, /@media\(max-width:760px\)/);
  assert.match(css, /prefers-reduced-motion/);
});

test("Galaxy Center remains embedded in the main poster panel", async () => {
  const page = await readFile(new URL("../app/dharm/experience/experience.jsx", import.meta.url), "utf8");
  assert.match(page, /id="poster-galaxy"/);
  assert.match(page, /<UniverseWorld\s*\/>/);
  assert.match(page, /Galaxy Center/);
});
