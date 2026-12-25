import test from "node:test";
import assert from "node:assert/strict";
import { fetchEditorialNewsSources } from "../lib/orion-news-fallback.mjs";

function rssItem({ title, url, description, publishedAt }) {
  return "<item><title>" + title + "</title><link>" + url + "</link><description>" + description + "</description><pubDate>" + publishedAt + "</pubDate></item>";
}

test("prioritizes concurrent Indian publisher feeds and returns fresh relevant headlines", async () => {
  const now = new Date().toUTCString();
  const body = "<rss><channel>" + rssItem({
    title: "Union Cabinet approves major public transport programme for Indian states",
    url: "https://www.thehindu.com/news/national/union-cabinet-public-transport/article123456.ece",
    description: "The Union Cabinet approved a new public transport programme to support infrastructure and mobility projects across several Indian states.",
    publishedAt: now,
  }) + "</channel></rss>";
  const calls = [];
  const result = await fetchEditorialNewsSources({
    objective: "India latest news today Muje aaj ki live news batao",
    fetchImpl: async (url) => {
      calls.push(url);
      return { ok: true, text: async () => body };
    },
  });
  assert.equal(calls.length, 7);
  assert.equal(result.provider, "Indian publisher and government RSS feeds");
  assert.equal(result.accessMode, "priority-editorial-rss");
  assert.equal(result.results.length, 1);
  assert.match(result.results[0].title, /Union Cabinet approves/);
  assert.ok(["The Hindu — National", "The Indian Express — India", "Hindustan Times — India", "BBC Hindi", "Live Hindustan — National", "Aaj Tak", "Press Information Bureau"].includes(result.results[0].provider));
});

test("rejects stale, undated and irrelevant editorial feed items", async () => {
  const body = "<rss><channel>" +
    rssItem({
      title: "India government announced an old public transport programme",
      url: "https://pib.gov.in/PressReleasePage.aspx?PRID=111",
      description: "The government announced an old transport project for India and released implementation details for the public.",
      publishedAt: "Sat, 01 Jan 2022 08:00:00 GMT",
    }) +
    "<item><title>India news today</title><link>https://pib.gov.in/PressReleasePage.aspx?PRID=222</link><description>Short description</description></item>" +
    rssItem({
      title: "Unrelated entertainment event announced by overseas publisher",
      url: "https://example.org/entertainment/event",
      description: "An entertainment event was announced with a new release schedule and details for attendees.",
      publishedAt: new Date().toUTCString(),
    }) +
    "</channel></rss>";
  const result = await fetchEditorialNewsSources({
    objective: "India latest news today",
    fetchImpl: async () => ({ ok: true, text: async () => body }),
  });
  assert.equal(result, null);
});

test("uses Rajasthan-specific publisher feeds for regional news requests", async () => {
  const urls = [];
  const result = await fetchEditorialNewsSources({
    objective: "Rajasthan Jaipur latest news today",
    fetchImpl: async (url) => {
      urls.push(url);
      return { ok: true, text: async () => "<rss><channel></channel></rss>" };
    },
  });
  assert.equal(result, null);
  assert.equal(urls.length, 6);
  assert.ok(urls.some((url) => url.includes("rajasthan")));
  assert.ok(urls.some((url) => url.includes("jaipur")));
});
