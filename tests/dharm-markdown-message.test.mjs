import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const renderer = await readFile(new URL("../app/dharm/experience/markdown-message.jsx", import.meta.url), "utf8");
const styles = await readFile(new URL("../app/dharm/galaxy-home.css", import.meta.url), "utf8");

test("DHARM markdown renderer converts HTML break tokens into real line breaks", () => {
  assert.ok(renderer.includes(String.raw\`<br\s*\/?>\`));
  assert.ok(renderer.includes("return <br key={key}/>;"));
  assert.doesNotMatch(renderer, /dangerouslySetInnerHTML/);
});

test("DHARM markdown tables keep Hindi labels readable on narrow screens", () => {
  assert.ok(styles.includes("table-layout: fixed;"));
  assert.ok(styles.includes("width: 28%;"));
  assert.ok(styles.includes("overflow-wrap: break-word;"));
  assert.ok(styles.includes("@media (max-width: 600px)"));
  assert.ok(styles.includes("-webkit-overflow-scrolling: touch;"));
});
