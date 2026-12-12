import test from "node:test";
import assert from "node:assert/strict";
import { extractPageHeadingText } from "../lib/orion-page-content.mjs";

test("preserves document title and H1 before header chrome is stripped", () => {
  const html = `<!doctype html><html><head><title>Website of Sarva Shiksha Abhiyan | National Portal of India</title></head><body><header><h1>Website of Sarva Shiksha Abhiyan</h1><nav>Home</nav></header><main><p>Government programme information and details.</p></main></body></html>`;
  const headings = extractPageHeadingText(html);
  assert.match(headings, /Website of Sarva Shiksha Abhiyan/);
  assert.match(headings, /National Portal of India/);
  assert.doesNotMatch(headings, /Home/);
});

test("decodes HTML entities and strips markup from headings", () => {
  const headings = extractPageHeadingText("<title>Education &amp; Learning</title><h1><span>School &amp; Literacy</span></h1>");
  assert.equal(headings, "Education & Learning School & Literacy");
});

test("returns an empty string when a page has no title or H1", () => {
  assert.equal(extractPageHeadingText("<html><body><p>content only</p></body></html>"), "");
});
