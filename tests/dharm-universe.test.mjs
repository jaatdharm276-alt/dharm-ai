import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("DHARM experience exposes an interactive WebGL universe, not only CSS animation", async () => {
  const world = await readFile(new URL("../app/dharm/experience/universe-world.jsx", import.meta.url), "utf8");
  const route = await readFile(new URL("../app/dharm/experience/page.jsx", import.meta.url), "utf8");
  assert.match(route, /DharmExperience/);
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
  assert.match(world, /AGENT/);
  assert.match(world, /RESEARCH/);
  assert.match(world, /WORKSPACE/);
  assert.match(world, /VOICE/);
});

test("DHARM galaxy experience mounts the 3D world and preserves chat and voice agent", async () => {
  const page = await readFile(new URL("../app/dharm/experience/experience.jsx", import.meta.url), "utf8");
  assert.match(page, /<UniverseWorld\s*\/>/);
  assert.match(page, /\/api\/dharm\/chat/);
  assert.match(page, /\/api\/dharm\/agent/);
  assert.match(page, /SpeechRecognition/);
  assert.match(page, /speechSynthesis/);
  assert.match(page, /Command Center/);
});

test("DHARM universe uses the holographic intelligence-brain visual language", async () => {
  const experienceCss = await readFile(new URL("../app/dharm/experience/experience.css", import.meta.url), "utf8");
  const worldCss = await readFile(new URL("../app/dharm/experience/universe-world.css", import.meta.url), "utf8");
  assert.match(experienceCss, /dx-brain-pulse/);
  assert.match(experienceCss, /content:"🧠"/);
  assert.match(experienceCss, /dx-neural-orbit/);
  assert.match(worldCss, /uw-brain-pulse/);
  assert.match(worldCss, /content:none/);
  assert.match(worldCss, /backdrop-filter:blur/);
});
