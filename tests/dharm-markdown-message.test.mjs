import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const renderer = await readFile(new URL("../app/dharm/experience/markdown-message.jsx", import.meta.url), "utf8");
const styles = await readFile(new URL("../app/dharm/galaxy-home.css", import.meta.url), "utf8");

test("DHARM markdown renderer converts HTML break tokens into real line breaks", () => {
  assert.match(renderer, /<br\\s*\\\\\\/?>/i);
  assert.match(renderer, /return <br key=\\{key\\}\\/>/);
  assert.doesNotMatch(renderer, /dangerouslySetInnerHTML/);
});

test("DHARM markdown tables keep Hindi labels readable on narrow screens", () => {
  assert.match(styles, /\\.dx-markdown-table\\s*\\{[^}]*table-layout:\\s*fixed/s);
  assert.match(styles, /\\.dx-markdown-table th:first-child,[\\s\\S]*?width:\\s*28%/);
  assert.match(styles, /overflow-wrap:\\s*break-word/);
  assert.match(styles, /@media \\(max-width:\\s*600px\\)/);
  assert.match(styles, /-webkit-overflow-scrolling:\\s*touch/);
});
