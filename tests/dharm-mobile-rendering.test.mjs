import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const styles = await readFile(new URL("../app/dharm/galaxy-home.css", import.meta.url), "utf8");
const renderer = await readFile(new URL("../app/dharm/experience/markdown-message.jsx", import.meta.url), "utf8");
const home = await readFile(new URL("../app/dharm/galaxy-home.jsx", import.meta.url), "utf8");

test("mobile chat layout reserves a real scroll region above the composer", () => {
  assert.match(styles, /\.dc-main\s*\{[^}]*flex:\s*1 1 0/s);
  assert.match(styles, /\.dc-main\s*\{[^}]*min-height:\s*0/s);
  assert.match(styles, /\.dc-messages\s*\{[^}]*overflow-y:\s*auto/s);
  assert.match(styles, /\.dc-compose-area\s*\{[^}]*flex:\s*0 0 auto/s);
  assert.match(styles, /safe-area-inset-bottom/);
});

test("mobile markdown code blocks wrap long lines and remain keyboard reachable", () => {
  assert.match(styles, /\.dx-code-block\s*\{[^}]*white-space:\s*pre-wrap/s);
  assert.match(styles, /\.dx-code-block\s*\{[^}]*overflow-wrap:\s*anywhere/s);
  assert.match(renderer, /tabIndex=\{0\}/);
  assert.match(renderer, /aria-label=\{language \? language \+ " code block" : "Code block"\}/);
});

test("Hindi response typography does not introduce letter tracking", () => {
  assert.match(styles, /\.dx-markdown\s*\{[^}]*letter-spacing:\s*normal/s);
  assert.match(styles, /\.dx-markdown\s*\{[^}]*word-spacing:\s*normal/s);
  assert.match(styles, /\.dx-markdown p\s*\{[^}]*white-space:\s*pre-line/s);
});

test("the existing composer markup and composer styling are not modified by this fix", () => {
  assert.match(home, /className="dc-composer"/);
  assert.match(home, /className="dc-compose-area"/);
  const fixStart = styles.indexOf("/* Mobile response/layout hardening.");
  assert.ok(fixStart >= 0);
  const fix = styles.slice(fixStart);
  assert.doesNotMatch(fix, /\.dc-composer(?:\s|\{|\.)/);
  assert.doesNotMatch(fix, /\.dc-composer textarea/);
});
