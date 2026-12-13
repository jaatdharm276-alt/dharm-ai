import test from "node:test";
import assert from "node:assert/strict";
import { enrichSearchResultsWithPageContent } from "../lib/orion-safe-page-fetch.mjs";

test("keeps search results without making server-side requests to untrusted URLs", async () => {
  const candidates = [
    { title: "Public", url: "https://example.com/", content: "provider snippet" },
    { title: "Internal-looking", url: "https://attacker.example/", content: "snippet" },
    { title: "IPv6 literal", url: "https://[::1]/", content: "snippet" },
    { title: "Fourth", url: "https://four.example/", content: "snippet" },
  ];
  const result = await enrichSearchResultsWithPageContent(candidates);
  assert.deepEqual(result, candidates.slice(0, 3));
});

test("returns an empty list for non-array input", async () => {
  assert.deepEqual(await enrichSearchResultsWithPageContent(null), []);
});

test("honors an already-aborted request signal", async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    enrichSearchResultsWithPageContent([{ url: "https://example.com/" }], controller.signal),
    { name: "AbortError" },
  );
});
