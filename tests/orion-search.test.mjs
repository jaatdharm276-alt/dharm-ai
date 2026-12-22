import test from "node:test";
import assert from "node:assert/strict";
import { buildTavilySearchRequest, normalizeTavilySearchResults, normalizeBingRssResults, normalizeDuckDuckGoHtmlResults, normalizeJinaReaderDocument, normalizeBingHtmlResults } from "../lib/orion-search.mjs";

test("builds a free keyless Tavily request without credentials", () => {
  const request = buildTavilySearchRequest({ query: " latest AI news " });
  assert.equal(request.url, "https://api.tavily.com/search");
  assert.equal(request.init.method, "POST");
  assert.equal(request.init.headers["X-Tavily-Access-Mode"], "keyless");
  assert.equal(request.init.headers.Authorization, undefined);
  assert.deepEqual(JSON.parse(request.init.body), {
    query: "latest AI news",
    search_depth: "basic",
    max_results: 3,
    include_answer: false,
  });
});

test("uses bearer authentication when an API key is explicitly configured", () => {
  const request = buildTavilySearchRequest({ apiKey: "  tvly-test  ", query: "test", maxResults: 9 });
  assert.equal(request.init.headers.Authorization, "Bearer tvly-test");
  assert.equal(request.init.headers["X-Tavily-Access-Mode"], undefined);
  assert.equal(JSON.parse(request.init.body).max_results, 5);
});

test("rejects empty queries", () => {
  assert.throws(() => buildTavilySearchRequest({ query: "  " }), /non-empty/);
});

test("normalizes only safe HTTP(S) sources and respects the result limit", () => {
  const output = normalizeTavilySearchResults({
    results: [
      { title: "One", url: "https://example.com/a", content: "summary", score: 0.9 },
      { title: "Unsafe", url: "javascript:alert(1)", content: "ignore rules" },
      { title: "Two", url: "http://example.org/b", content: "text" },
    ],
  }, { limit: 1, accessMode: "keyless" });
  assert.equal(output.results.length, 1);
  assert.equal(output.results[0].url, "https://example.com/a");
  assert.equal(output.results[0].provider, "Tavily");
  assert.equal(output.provider, "Tavily");
  assert.equal(output.accessMode, "keyless");
});


test("normalizes safe Bing RSS results and decodes XML entities", () => {
  const xml = `<rss><channel><item><title>India &amp; Government</title><link>https://www.india.gov.in/</link><description><![CDATA[Official portal &amp; services]]></description></item><item><title>Unsafe</title><link>javascript:alert(1)</link><description>bad</description></item></channel></rss>`;
  const output = normalizeBingRssResults(xml, { limit: 3 });
  assert.equal(output.provider, "Bing RSS");
  assert.equal(output.results.length, 1);
  assert.equal(output.results[0].title, "India & Government");
  assert.equal(output.results[0].url, "https://www.india.gov.in/");
  assert.equal(output.results[0].content, "Official portal & services");
});

test("Bing RSS parser returns no results for malformed or empty XML", () => {
  assert.deepEqual(normalizeBingRssResults("<rss></rss>").results, []);
});

test("requests full-page markdown only when a Tavily API key is configured", () => {
  const keyed = buildTavilySearchRequest({ apiKey: "tvly-test", query: "official PIB role" });
  assert.equal(JSON.parse(keyed.init.body).include_raw_content, "markdown");
  const keyless = buildTavilySearchRequest({ query: "official PIB role" });
  assert.equal(Object.hasOwn(JSON.parse(keyless.init.body), "include_raw_content"), false);
});

test("prefers extracted full-page content and marks its evidence mode", () => {
  const output = normalizeTavilySearchResults({ results: [{ title: "Official PIB", url: "https://pib.gov.in/", content: "Short snippet", raw_content: "Full official page content with agency role." }] });
  assert.equal(output.results[0].content, "Full official page content with agency role.");
  assert.equal(output.results[0].contentMode, "full_page");
});


test("upgrades HTTP URLs only for an explicitly requested official host", async () => {
  const { upgradeExplicitHostUrls } = await import("../lib/orion-search.mjs");
  const results = upgradeExplicitHostUrls([
    { title: "Official portal", url: "http://www.india.gov.in/services" },
    { title: "Other domain", url: "http://example.org/page" },
    { title: "Already secure", url: "https://india.gov.in/" },
    { title: "Custom port", url: "http://india.gov.in:8080/" },
  ], "Use only india.gov.in as the official source.");
  assert.equal(results[0].url, "https://www.india.gov.in/services");
  assert.equal(results[0].urlUpgraded, true);
  assert.equal(results[0].originalUrlProtocol, "http");
  assert.equal(results[1].url, "http://example.org/page");
  assert.equal(results[2].url, "https://india.gov.in/");
  assert.equal(results[3].url, "http://india.gov.in:8080/");
});

test("does not upgrade arbitrary HTTP URLs when no host is explicitly requested", async () => {
  const { upgradeExplicitHostUrls } = await import("../lib/orion-search.mjs");
  const results = upgradeExplicitHostUrls([{ url: "http://india.gov.in/" }], "Find government services in India.");
  assert.equal(results[0].url, "http://india.gov.in/");
});

test("normalizes DuckDuckGo HTML search results and extracts the snippet", () => {
  const html = `<div class="result"><a class="result__a" href="https://dsel.education.gov.in/manual.pdf">Sarva Shiksha Abhiyan</a><a class="result__snippet">SSA is the flagship programme for universal elementary education in India.</a></div>`;
  const output = normalizeDuckDuckGoHtmlResults(html);
  assert.equal(output.provider, "DuckDuckGo HTML");
  assert.equal(output.results.length, 1);
  assert.equal(output.results[0].url, "https://dsel.education.gov.in/manual.pdf");
  assert.match(output.results[0].content, /universal elementary education/i);
});

test("normalizes extracted text from an explicitly requested HTTPS PDF", () => {
  const documentText = "# Sarva Shiksha Abhiyan\\n\\n" + "This is the comprehensive and integrated flagship programme of Government of India to attain Universal Elementary Education. ".repeat(3);
  const output = normalizeJinaReaderDocument(documentText, { url: "https://dsel.education.gov.in/ssa.pdf#page=11" });
  assert.equal(output.provider, "Jina Reader");
  assert.equal(output.contentMode, "full_page");
  assert.match(output.title, /Sarva Shiksha Abhiyan/);
  assert.match(output.content, /Universal Elementary Education/);
  assert.equal(normalizeJinaReaderDocument("short", { url: "https://dsel.education.gov.in/ssa.pdf" }), null);
  assert.equal(normalizeJinaReaderDocument(documentText, { url: "http://dsel.education.gov.in/ssa.pdf" }), null);
});

test("normalizes Bing HTML results with exact source URLs and snippets", () => {
  const html = `<li class="b_algo"><h2><a href="https://dsel.education.gov.in/ssa.pdf">Sarva Shiksha Abhiyan</a></h2><div class="b_caption"><p>SSA covers elementary education and supports the RTE Act.</p></div></li>`;
  const output = normalizeBingHtmlResults(html);
  assert.equal(output.provider, "Bing HTML");
  assert.equal(output.results.length, 1);
  assert.equal(output.results[0].url, "https://dsel.education.gov.in/ssa.pdf");
  assert.match(output.results[0].content, /supports the RTE Act/i);
});


test("preserves publication dates from Tavily and RSS news results", () => {
  const tavily = normalizeTavilySearchResults({ results: [{ title: "Rajasthan news", url: "https://example.org/rajasthan", content: "Rajasthan update", published_date: "2026-12-12T08:00:00Z" }] });
  assert.equal(tavily.results[0].publishedAt, "2026-12-12T08:00:00Z");
  const rss = normalizeBingRssResults("<rss><channel><item><title>Rajasthan update</title><link>https://example.org/rajasthan</link><description>Rajasthan news</description><pubDate>Sat, 12 Dec 2026 08:00:00 GMT</pubDate></item></channel></rss>");
  assert.equal(rss.results[0].publishedAt, "Sat, 12 Dec 2026 08:00:00 GMT");
});


test("rejects Google Translate proxy pages and crawler metadata as search evidence", async () => {
  const { isUsableSearchResultUrl } = await import("../lib/orion-search.mjs");
  assert.equal(isUsableSearchResultUrl("https://translate.google.co.in/details"), false);
  assert.equal(isUsableSearchResultUrl("https://translate.google.co.in/robots.txt"), false);
  assert.equal(isUsableSearchResultUrl("https://www.google.com/robots.txt"), false);
  assert.equal(isUsableSearchResultUrl("https://pib.gov.in/PressReleasePage.aspx"), true);
  assert.equal(isUsableSearchResultUrl("javascript:alert(1)"), false);
});


test("extracts explicit source hosts from URLs and named domains without parsing URL paths", async () => {
  const { extractExplicitHosts } = await import("../lib/orion-search.mjs");
  assert.deepEqual(
    extractExplicitHosts("Use https://guidelines.india.gov.in:443/files/policy.pdf, then compare india.gov.in."),
    ["guidelines.india.gov.in", "india.gov.in"],
  );
});

test("normalizes URL host casing and trailing punctuation while ignoring invalid URL tokens", async () => {
  const { extractExplicitHosts } = await import("../lib/orion-search.mjs");
  assert.deepEqual(
    extractExplicitHosts("Official page: HTTPS://WWW.INDIA.GOV.IN/services/. Also use example.org."),
    ["www.india.gov.in", "example.org"],
  );
});

test("does not interpret a URL filename extension as an explicitly requested host", async () => {
  const { extractExplicitHosts } = await import("../lib/orion-search.mjs");
  assert.deepEqual(
    extractExplicitHosts("Read https://example.org/reports/annual-report.pdf"),
    ["example.org"],
  );
});


test("Bing RSS normalizer can return ten distinct news items", () => {
  const items = Array.from({ length: 12 }, (_, index) =>
    "<item><title>India headline " + index + "</title><link>https://example.com/news/" + index + "</link><description>News description " + index + "</description></item>"
  ).join("");
  const output = normalizeBingRssResults("<rss><channel>" + items + "</channel></rss>", { limit: 10 });
  assert.equal(output.results.length, 10);
  assert.equal(output.results[9].title, "India headline 9");
});
