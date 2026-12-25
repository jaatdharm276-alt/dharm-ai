import { normalizeBingRssResults, isUsableSearchResultUrl } from "./orion-search.mjs";
import { filterRelevantAgentSources } from "./orion-agent-evidence.mjs";

function selectEditorialFeeds(objective = "") {
  const text = String(objective || "");
  const international = /\\b(?:world|international|global|foreign|abroad|videsh|videshon|duniya|vishwa)\\b|विदेश|दुनिया|विश्व|अंतरराष्ट्रीय/i.test(text);
  const rajasthan = /(?:rajasthan|राजस्थान|jaipur|जयपुर)/i.test(text);

  if (international) {
    return {
      provider: "International publisher RSS feeds",
      feeds: [
        { name: "BBC World", url: "https://feeds.bbci.co.uk/news/world/rss.xml" },
        { name: "The Hindu — World", url: "https://www.thehindu.com/news/international/feeder/default.rss" },
      ],
    };
  }

  if (rajasthan) {
    return {
      provider: "Rajasthan publisher RSS feeds",
      feeds: [
        { name: "Amar Ujala — Rajasthan", url: "https://www.amarujala.com/rss/rajasthan.xml" },
        { name: "Amar Ujala — Jaipur", url: "https://www.amarujala.com/rss/jaipur.xml" },
        { name: "Live Hindustan — Rajasthan", url: "https://api.livehindustan.com/feeds/rss/rajasthan/rssfeed.xml" },
        { name: "Live Hindustan — Jaipur", url: "https://api.livehindustan.com/feeds/rss/rajasthan/jaipur/rssfeed.xml" },
      ],
    };
  }

  return {
    provider: "Indian publisher and government RSS feeds",
    feeds: [
      { name: "The Hindu — National", url: "https://www.thehindu.com/news/national/feeder/default.rss" },
      { name: "The Indian Express — India", url: "https://indianexpress.com/section/india/feed/" },
      { name: "Press Information Bureau", url: "https://pib.gov.in/RssMain.aspx?ModId=6&Lang=1&Regid=1" },
    ],
  };
}

/**
 * Fast, independent live-news path. Publisher feeds are queried concurrently
 * before slower general-purpose search providers, so a provider timeout or
 * quota failure cannot consume the entire Agent deadline before news fallback.
 */
export async function fetchEditorialNewsSources({
  objective = "",
  signal,
  fetchImpl = fetch,
  timeoutMs = 6500,
  limit = 10,
} = {}) {
  const selected = selectEditorialFeeds(objective);
  const feedResults = await Promise.allSettled(selected.feeds.map(async (feed) => {
    const timeout = AbortSignal.timeout(timeoutMs);
    const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const response = await fetchImpl(feed.url, {
      method: "GET",
      headers: {
        Accept: "application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
        "User-Agent": "DHARM-AI/1.0 (+https://dharm-ai.vercel.app)",
      },
      cache: "no-store",
      signal: requestSignal,
    });
    if (!response?.ok) return [];
    const parsed = normalizeBingRssResults(await response.text(), {
      limit: 10,
      provider: feed.name,
    });
    return parsed.results;
  }));

  const candidates = feedResults.flatMap((result) => result.status === "fulfilled" ? result.value : []);
  const unique = [...new Map(candidates
    .filter((source) => isUsableSearchResultUrl(source?.url))
    .map((source) => [source.url, source])).values()];
  const relevant = filterRelevantAgentSources(unique, objective).slice(0, Math.max(1, Math.min(10, limit)));

  if (!relevant.length) return null;
  return {
    results: relevant,
    provider: selected.provider,
    accessMode: "priority-editorial-rss",
    note: "Fresh headlines and publication dates were retrieved from publisher or government RSS feeds. Treat headline metadata as unverified evidence and cite the original publisher URL.",
  };
}
