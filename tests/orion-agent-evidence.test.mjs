import test from "node:test";
import assert from "node:assert/strict";
import {
  appendRelevantSourceCitations,
  buildAgentEvidenceAnswer,
  buildCurrentNewsFallbackAnswer,
  buildNewsDigestAnswer,
  buildObjectiveSearchQuery,
  isRelevantAgentSource,
  filterRelevantAgentSources,
} from "../lib/orion-agent-evidence.mjs";

const objective = "भारत और जापान में Industry 5.0 के विकास की तुलना करो। 2022 से 2026 तक Robotics, AI और Automation के वास्तविक आँकड़े खोजो।";

test("builds a readable partial answer from relevant web evidence", () => {
  const answer = buildAgentEvidenceAnswer({ objective, toolResults: [
    { name: "get_india_datetime", result: { timezone: "Asia/Kolkata", current: "Saturday, 14 November 2026 at 7:06 pm IST" } },
    { name: "search_web", result: { results: [
      { title: "Japan Industry 5.0 robotics AI", url: "https://example.org/japan-industry", content: "Japan is investing in Industry 5.0 robotics and AI automation." },
    ] } },
  ] });
  assert.doesNotMatch(answer, /Japan is investing/);
  assert.match(answer, /कोई तथ्यात्मक दावा/);
  assert.match(answer, /Asia\/Kolkata/);
  assert.match(answer, /https:\/\/example\.org/);
  assert.match(answer, /आंशिक परिणाम/);
});

test("rejects unrelated general country pages for a specific research task", () => {
  const answer = buildAgentEvidenceAnswer({ objective, toolResults: [
    { name: "search_web", result: { results: [
      { title: "India - Wikipedia", url: "https://en.wikipedia.org/wiki/India", content: "India is a country in South Asia and the world's most populous country." },
    ] } },
  ] });
  assert.match(answer, /मुख्य विषय से मेल खाने वाला/);
  assert.doesNotMatch(answer, /wikipedia\.org/);
});

test("removes bracketed citation artifacts from snippets", () => {
  const answer = buildAgentEvidenceAnswer({ objective, toolResults: [
    { name: "search_web", result: { results: [
      { title: "Industry 5.0 India Japan", url: "https://example.org/i5", content: "Industry 5.0 [20] in India and Japan [[21]] supports robotics." },
    ] } },
  ] });
  assert.doesNotMatch(answer, /\[\[?\d+/);
});

test("accepts aligned search suggestions but discards unrelated model-generated queries", () => {
  const aligned = buildObjectiveSearchQuery(objective, "Industry 5.0 robotics Japan");
  assert.match(aligned, /Industry 5.0/);
  assert.match(aligned, /Japan/);
  assert.match(aligned, /robotics/);
  const unrelated = buildObjectiveSearchQuery(objective, "Kansas City Royals baseball");
  assert.match(unrelated, /Industry 5.0/);
  assert.doesNotMatch(unrelated, /Kansas City|Royals|baseball/);
});

test("requires topical overlap in source text and rejects URL-only keyword matches", () => {
  assert.equal(isRelevantAgentSource({ title: "India", content: "India is a country." }, objective), false);
  assert.equal(isRelevantAgentSource({ title: "Industry 5.0 Japan robotics", content: "Japan uses robotics and AI automation." }, objective), true);
  assert.equal(isRelevantAgentSource({ title: "Official research page", content: "", description: "", url: "https://example.org/industry-5.0-japan-robotics" }, objective), false);
  assert.equal(isRelevantAgentSource({ title: "Industry 5.0 Japan robotics", content: "", url: "https://example.org/unrelated" }, objective), true);
});

test("does not leak an unverified draft when the verifier fails", async () => {
  const { buildPartialRecoveryAnswer } = await import("../lib/orion-agent-recovery.mjs");
  const answer = buildPartialRecoveryAnswer({
    draft: "ABB opened a factory in 2022 and productivity increased by 40%.",
    failureStage: "verification",
    toolResults: [{ name: "search_web", result: { results: [
      { title: "Industry 5.0 market overview", url: "https://example.org/industry-5" },
    ] } }],
  });
  assert.doesNotMatch(answer, /ABB opened/);
  assert.doesNotMatch(answer, /40%/);
  assert.match(answer, /Verification पूरी न होने/);
  assert.match(answer, /https:\/\/example\.org\/industry-5/);
});

test("evidence fallback lists relevant sources without asserting their snippets as facts", () => {
  const answer = buildAgentEvidenceAnswer({ objective, toolResults: [
    { name: "search_web", result: { results: [
      { title: "Industry 5.0 Japan robotics", url: "https://example.org/japan", content: "Unsupported claim that output rose 99%." },
    ] } },
  ] });
  assert.match(answer, /https:\/\/example\.org\/japan/);
  assert.doesNotMatch(answer, /output rose 99%/);
  assert.match(answer, /कोई तथ्यात्मक दावा/);
});

test("appends exact HTTPS URLs from relevant collected sources", () => {
  const answer = "PIB भारत सरकार की मीडिया सूचना एजेंसी है।";
  const result = appendRelevantSourceCitations(answer, [
    { name: "search_web", result: { results: [
      { title: "Press Information Bureau", url: "https://www.pib.gov.in/PressReleasePage.aspx", content: "Press Information Bureau disseminates information about Government policies, programmes and initiatives." },
      { title: "Unrelated weather page", url: "https://weather.example.com/", content: "Hourly weather in another city." },
      { title: "Insecure mirror", url: "http://www.pib.gov.in/old", content: "Press Information Bureau government news." },
    ] } },
  ], "Press Information Bureau PIB भारत सरकार की भूमिका");
  assert.match(result, /https:\/\/www\.pib\.gov\.in\/PressReleasePage\.aspx/);
  assert.doesNotMatch(result, /weather\.example\.com/);
  assert.doesNotMatch(result, /http:\/\/www\.pib\.gov\.in/);
});

test("does not invent citations when no relevant HTTPS result exists", () => {
  const answer = "स्रोत उपलब्ध नहीं हैं।";
  const result = appendRelevantSourceCitations(answer, [
    { name: "search_web", result: { results: [
      { title: "Unrelated source", url: "https://weather.example.com/", content: "Weather forecast." },
    ] } },
  ], "Press Information Bureau PIB government communications");
  assert.equal(result, answer);
});

test("does not duplicate a source URL already present in the answer", () => {
  const answer = "PIB information. https://www.pib.gov.in/";
  const result = appendRelevantSourceCitations(answer, [
    { name: "search_web", result: { results: [
      { title: "Press Information Bureau", url: "https://www.pib.gov.in/", content: "Press Information Bureau government information media." },
    ] } },
  ], "Press Information Bureau PIB government information");
  assert.equal((result.match(/https:\/\/www\.pib\.gov\.in\//g) || []).length, 1);
});


test("enriches search candidates before applying topical relevance filtering", async () => {
  const candidates = [
    { title: "Services | National Portal of India", snippet: "Official services portal", url: "https://www.india.gov.in/services" },
    { title: "Unrelated sports results", snippet: "Cricket scores", url: "https://sports.example.org/" },
  ];
  let enrichmentSawAllCandidates = false;
  const relevant = await (await import("../lib/orion-agent-evidence.mjs")).enrichThenFilterAgentSources(
    candidates,
    "Name one category listed under Services by Category on india.gov.in",
    async (sources) => {
      enrichmentSawAllCandidates = sources.length === 2;
      return [
        { ...sources[0], contentMode: "full_page", content: "Services by Category Education & Learning Health & Wellness" },
        { ...sources[1], contentMode: "full_page", content: "Cricket scores and sports fixtures" },
      ];
    },
  );
  assert.equal(enrichmentSawAllCandidates, true);
  assert.equal(relevant.length, 1);
  assert.match(relevant[0].content, /Education & Learning/);
});

test("filters irrelevant search results before they are sent to the model", () => {
  const sources = filterRelevantAgentSources([
    { title: "Press Information Bureau", content: "The Press Information Bureau is the nodal agency of Government of India." },
    { title: "Kansas City Royals", content: "Latest Major League Baseball team news and updates." },
  ], "What is the role of Press Information Bureau PIB in India?");
  assert.equal(sources.length, 1);
  assert.equal(sources[0].title, "Press Information Bureau");
});

test("does not append unrelated lexical matches when verifier already cited a retrieved official source", () => {
  const answer = "PIB role. https://www.pib.gov.in/Content/224_5_AboutPIB.aspx";
  const result = appendRelevantSourceCitations(answer, [{ name: "search_web", result: { results: [
    { title: "About PIB", url: "https://www.pib.gov.in/Content/224_5_AboutPIB.aspx", content: "Press Information Bureau Government of India media information." },
    { title: "Overview of Press Information Bureau", url: "https://www.scribd.com/document/509405000/pib", content: "Press Information Bureau mass media public sphere." },
  ] } }], "Press Information Bureau PIB India role");
  assert.doesNotMatch(result, /scribd\\.com/);
});


test("rejects stale and undated results for current-news requests", async () => {
  const { filterRelevantAgentSources } = await import("../lib/orion-agent-evidence.mjs");
  const now = Date.parse("2026-12-13T12:00:00Z");
  const current = { title: "Rajasthan latest news 12 December 2026", content: "Rajasthan latest news: Jaipur state government announced a new public transport programme and released implementation details.", url: "https://news.example.in/rajasthan/jaipur-transport-programme", publishedAt: "2026-12-12T08:00:00Z" };
  const stale = { title: "Rajasthan ki Aaj ki badi khabar 13 November 2025", content: "Rajasthan news state update", publishedAt: "2025-11-13T08:00:00Z" };
  const undated = { title: "Rajasthan news latest", content: "Rajasthan news Jaipur state update" };
  const originalNow = Date.now;
  Date.now = () => now;
  try {
    const filtered = filterRelevantAgentSources([current, stale, undated], "Rajasthan latest news today");
    assert.deepEqual(filtered.map((item) => item.title), [current.title]);
  } finally { Date.now = originalNow; }
});


test("matches broad India news requests written in Hinglish without weakening freshness checks", () => {
  const now = Date.parse("2026-12-14T02:00:00Z");
  const originalNow = Date.now;
  Date.now = () => now;
  try {
    const objective = "Aaj ki India ki latest news sources ke saath batao";
    const currentNews = {
      title: "India latest headlines: national news updates",
      content: "Latest headlines and breaking news from India, including national policy, courts, economy and state government updates.",
      url: "https://news.example.in/india/latest-headlines",
      provider: "Google News RSS",
      publishedAt: "2026-12-14T01:30:00Z",
    };
    const unrelated = {
      title: "India travel guide",
      content: "Tourism destinations and travel advice in India.",
      publishedAt: "2026-12-14T01:30:00Z",
    };
    const stale = {
      title: "India latest news headlines",
      content: "Breaking news from India.",
      publishedAt: "2026-12-01T01:30:00Z",
    };
    assert.equal(isRelevantAgentSource(currentNews, objective), true);
    assert.deepEqual(filterRelevantAgentSources([currentNews, unrelated, stale], objective), [currentNews]);
  } finally {
    Date.now = originalNow;
  }
});


test("accepts fresh headlines returned by an India-scoped news index even when headline omits India", () => {
  const now = Date.parse("2026-12-14T02:00:00Z");
  const originalNow = Date.now;
  Date.now = () => now;
  try {
    const objective = "India latest news today";
    const indexedHeadline = {
      title: "Cabinet approves new infrastructure programme",
      content: "The Union Cabinet approved a new programme to support infrastructure development and public transport projects across multiple Indian states.",
      url: "https://news.example.org/india-cabinet-update",
      provider: "Google News RSS",
      publishedAt: "2026-12-14T01:40:00Z",
    };
    const staleHeadline = { ...indexedHeadline, publishedAt: "2026-12-01T01:40:00Z" };
    const unknownProvider = { ...indexedHeadline, provider: "Untrusted mirror" };
    assert.equal(isRelevantAgentSource(indexedHeadline, objective), true);
    assert.deepEqual(filterRelevantAgentSources([indexedHeadline, staleHeadline, unknownProvider], objective), [indexedHeadline]);
  } finally {
    Date.now = originalNow;
  }
});


test("rejects YouTube, Facebook and generic homepages from broad India news results", () => {
  const now = Date.parse("2026-12-14T02:00:00Z");
  const originalNow = Date.now;
  Date.now = () => now;
  try {
    const objective = "India latest news today";
    const provider = "Google News RSS";
    const dated = "2026-12-14T01:40:00Z";
    const bad = [
      { title: "YouTube", content: "Watch and share videos on YouTube with friends and the world.", url: "https://www.youtube.com/", provider, publishedAt: dated },
      { title: "YouTube - Facebook", content: "Connect with friends and the world around you.", url: "https://www.facebook.com/youtube/", provider, publishedAt: dated },
      { title: "About YouTube - YouTube", content: "Learn about YouTube and its mission to give everyone a voice.", url: "https://about.youtube.com/", provider, publishedAt: dated },
    ];
    const good = {
      title: "Cabinet approves major infrastructure programme for Indian states",
      content: "The Union Cabinet approved a new infrastructure programme on Monday. The programme will support state transport and logistics projects across India.",
      url: "https://www.example-news.in/india/cabinet-infrastructure-programme",
      provider,
      publishedAt: dated,
    };
    assert.deepEqual(filterRelevantAgentSources([...bad, good], objective), [good]);
  } finally {
    Date.now = originalNow;
  }
});


test("rejects unrelated medical and IMDb profiles from broad India news searches", () => {
  const now = Date.parse("2026-12-14T02:00:00Z");
  const originalNow = Date.now;
  Date.now = () => now;
  try {
    const objective = "Aaj ki India ki latest news sources ke saath batao";
    const provider = "Google News RSS";
    const publishedAt = "2026-12-14T01:40:00Z";
    const unrelated = [
      { title: "Michael Bradford, MD | Hip & Knee Specialist in Henderson", content: "Orthopedic surgeon specializing in hip and knee care, appointments and patient services in Henderson Nevada.", url: "https://www.nevadaorthopedic.com/provider/michael-s-bradford-md", provider, publishedAt },
      { title: "Michael Bradford - IMDb", content: "Michael Bradford biography, filmography and actor credits.", url: "https://www.imdb.com/name/nm15599710/", provider, publishedAt },
    ];
    const relevant = {
      title: "India government approves new infrastructure policy",
      content: "The Indian government announced the policy for national infrastructure projects and state transport development.",
      url: "https://news.example.in/india/government-approves-infrastructure-policy",
      provider,
      publishedAt,
    };
    assert.deepEqual(filterRelevantAgentSources([...unrelated, relevant], objective), [relevant]);
  } finally {
    Date.now = originalNow;
  }
});


test("rejects YouTube live landing pages from Hinglish current-news requests without an India qualifier", () => {
  const now = Date.parse("2026-12-16T05:00:00Z");
  const originalNow = Date.now;
  Date.now = () => now;
  try {
    const objective = "Live web search karke batao aaj ki taaja news";
    const provider = "Google News RSS";
    const publishedAt = "2026-12-16T04:30:00Z";
    const youtube = {
      title: "Live - YouTube",
      content: "Watch and share live videos on YouTube with friends and the world.",
      url: "https://www.youtube.com/LIVE",
      provider,
      publishedAt,
    };
    const article = {
      title: "Live news: Cabinet announces new national infrastructure plan",
      content: "Live news update: the government announced a new infrastructure plan today. Officials said the programme will support public transport and regional connectivity.",
      url: "https://news.example.in/live/cabinet-infrastructure-plan",
      provider,
      publishedAt,
    };
    assert.equal(isRelevantAgentSource(youtube, objective), false);
    assert.equal(isRelevantAgentSource(article, objective), true);
    assert.deepEqual(filterRelevantAgentSources([youtube, article], objective), [article]);
  } finally {
    Date.now = originalNow;
  }
});

test("partial recovery never surfaces a YouTube landing URL as a news source", async () => {
  const { buildPartialRecoveryAnswer } = await import("../lib/orion-agent-recovery.mjs");
  const now = Date.parse("2026-12-16T05:00:00Z");
  const originalNow = Date.now;
  Date.now = () => now;
  try {
    const answer = buildPartialRecoveryAnswer({
      draft: "Unverified breaking news.",
      failureStage: "verification",
      objective: "Live web search karke batao aaj ki taaja news",
      toolResults: [{ name: "search_web", result: { results: [
        { title: "Live - YouTube", content: "Watch and share videos on YouTube with friends and the world.", url: "https://www.youtube.com/LIVE", provider: "Google News RSS", publishedAt: "2026-12-16T04:30:00Z" },
      ] } }],
    });
    assert.doesNotMatch(answer, /youtube\\.com/i);
    assert.doesNotMatch(answer, /Unverified breaking news/);
    assert.match(answer, /कोई उपयोगी स्रोत नहीं मिला|वेब खोज पूरी नहीं हो सकी|verification चरण पूरा नहीं कर पाया/i);
  } finally {
    Date.now = originalNow;
  }
});


test("accepts fresh Indian publisher and government RSS articles as live-news evidence", () => {
  const now = Date.parse("2026-12-22T05:00:00Z");
  const originalNow = Date.now;
  Date.now = () => now;
  try {
    const objective = "India latest news today";
    const sources = [
      {
        title: "India government announces new rural infrastructure programme",
        content: "The Government of India announced a new rural infrastructure programme today. Officials said the initiative will support roads, public services and regional connectivity.",
        url: "https://www.thehindu.com/news/national/rural-infrastructure/article123.ece",
        provider: "The Hindu — National",
        publishedAt: "Mon, 22 Dec 2026 04:00:00 GMT",
      },
      {
        title: "Press Information Bureau reports national policy announcement",
        content: "The Ministry announced a new national policy today. The government said the policy will be implemented across India after consultation with state departments.",
        url: "https://pib.gov.in/PressReleasePage.aspx?PRID=123",
        provider: "Press Information Bureau",
        publishedAt: "Mon, 22 Dec 2026 03:30:00 GMT",
      },
    ];
    assert.deepEqual(filterRelevantAgentSources(sources, objective), sources);
  } finally {
    Date.now = originalNow;
  }
});


test("accepts fresh India-scoped GDELT news-index articles as evidence", () => {
  const now = Date.parse("2026-12-22T05:00:00Z");
  const originalNow = Date.now;
  Date.now = () => now;
  try {
    const objective = "India latest news today";
    const article = {
      title: "India government announces new national infrastructure policy",
      content: "India news index result. Source country: India. The government announced a national infrastructure policy today.",
      url: "https://www.example-news.in/india/infrastructure-policy",
      provider: "GDELT",
      publishedAt: "2026-12-22T04:00:00Z",
    };
    assert.deepEqual(filterRelevantAgentSources([article], objective), [article]);
  } finally {
    Date.now = originalNow;
  }
});

test("accepts fresh The Hindu Rajya Sabha headlines for a Hinglish live-news request", () => {
  const now = Date.parse("2026-12-22T06:00:00Z");
  const originalNow = Date.now;
  Date.now = () => now;
  try {
    const objective = "India latest news today";
    const article = {
      title: "Parliament Winter Session LIVE: Kharge accuses V-P of acting like volunteer of RSS in Rajya Sabha",
      content: "During the winter session of Parliament, Mallikarjun Kharge made remarks about the Vice President in the Rajya Sabha. The report covers proceedings in India's Parliament.",
      url: "https://www.thehindu.com/news/national/parliament-winter-session-live-updates-december-22-2026/article71843743.ece",
      provider: "The Hindu — National",
      publishedAt: "2026-12-22T05:30:00Z",
    };
    assert.deepEqual(filterRelevantAgentSources([article], objective), [article]);
  } finally {
    Date.now = originalNow;
  }
});

test("expands Hinglish foreign-news geography into global search terms", () => {
  const query = buildObjectiveSearchQuery("aaj ki videshon ki live news batao");
  assert.match(query, /international world/i);
});

test("accepts fresh BBC World evidence for international news", () => {
  const now = Date.parse("2026-12-22T06:00:00Z");
  const originalNow = Date.now;
  Date.now = () => now;
  try {
    const objective = "World international latest news today aaj ki videshon ki live news batao";
    const article = {
      title: "UN Security Council calls emergency meeting over international crisis",
      content: "The United Nations Security Council called an emergency meeting to discuss a developing international crisis and diplomatic response.",
      url: "https://www.bbc.com/news/world-example",
      provider: "BBC World",
      publishedAt: "2026-12-22T05:30:00Z",
    };
    assert.deepEqual(filterRelevantAgentSources([article], objective), [article]);
  } finally {
    Date.now = originalNow;
  }
});

test("does not leak India-only publisher feeds into an international news request", () => {
  const objective = "World international latest news today videshon ki live news";
  const indiaArticle = {
    title: "Parliament Winter Session LIVE: Rajya Sabha proceedings",
    content: "India Parliament proceedings and government policy discussion.",
    url: "https://www.thehindu.com/news/national/example/article.ece",
    provider: "The Hindu — National",
    publishedAt: "2026-12-22T05:30:00Z",
  };
  assert.deepEqual(filterRelevantAgentSources([indiaArticle], objective), []);
});

test("accepts fresh Jaipur local news evidence for a Rajasthan request", () => {
  const now = Date.parse("2026-12-22T06:00:00Z");
  const originalNow = Date.now;
  Date.now = () => now;
  try {
    const objective = "Rajasthan Jaipur India latest news today";
    const article = {
      title: "Jaipur civic body announces new traffic diversion plan",
      content: "Jaipur Rajasthan civic officials announced a new traffic diversion plan for the city centre. The plan will be implemented from tomorrow.",
      url: "https://www.rajasthanpatrika.com/jaipur/news-example",
      provider: "Tavily",
      publishedAt: "2026-12-22T05:30:00Z",
    };
    assert.deepEqual(filterRelevantAgentSources([article], objective), [article]);
  } finally {
    Date.now = originalNow;
  }
});

test("rejects generic Fox News section pages for international live news", () => {
  const objective = "World international latest news today videshon ki news";
  const genericSection = {
    title: "World News Today Updates & Daily Headlines | Fox News",
    content: "Same Feed — New Name For You is now My News: Featuring the same personalized feed of stories and insights.",
    url: "https://www.foxnews.com/world",
    provider: "Tavily",
    publishedAt: "2026-12-22T04:07:00Z",
  };
  assert.deepEqual(filterRelevantAgentSources([genericSection], objective), []);
});

test("rejects evergreen Britannica pages for Rajasthan live news", () => {
  const objective = "Rajasthan Jaipur India latest news today";
  const evergreen = {
    title: "Rajasthan | History, Map, Capital, Population, & Facts | Britannica",
    content: "After 1947, when India achieved independence from British rule, the princely states and chiefships were integrated into India in stages, and Rajasthan assumed its present name.",
    url: "https://www.britannica.com/place/Rajasthan",
    provider: "Tavily",
    publishedAt: "2026-12-21T03:54:00Z",
  };
  assert.deepEqual(filterRelevantAgentSources([evergreen], objective), []);
});

test("rejects dated international evergreen explainers without a news event headline", () => {
  const objective = "World international latest news today";
  const evergreen = {
    title: "What to know about the history of international diplomacy",
    content: "A general overview of international diplomacy and its history across many decades.",
    url: "https://www.bbc.com/news/world/diplomacy-overview",
    provider: "BBC World",
    publishedAt: "2026-12-22T05:30:00Z",
  };
  assert.deepEqual(filterRelevantAgentSources([evergreen], objective), []);
});

test("uses expanded search objective when a short Hinglish news request needs fallback", () => {
  const fixedNow = Date.parse("2026-12-25T15:40:00Z");
  const originalNow = Date.now;
  Date.now = () => fixedNow;
  try {
    const source = {
      title: "Andhra Pradesh announces support for future space projects",
      content: "The Chief Minister said the State would support startups and entrepreneurs in space research.",
      url: "https://www.thehindu.com/news/national/andhra-pradesh/space-projects/article-test.ece",
      provider: "The Hindu — National",
      publishedAt: "2026-12-25T15:14:00Z",
    };
    const answer = buildCurrentNewsFallbackAnswer({
      message: "Aaj ki live news batao",
      searchObjective: "India latest news today",
      toolResults: [{ name: "search_web", result: { results: [source] } }],
    });
    assert.match(answer, /Andhra Pradesh announces support for future space projects/);
    assert.match(answer, /The Hindu/);
    assert.match(answer, /IST/);
    assert.doesNotMatch(answer, /स्रोत-अंश|Verification diagnostic/);
  } finally {
    Date.now = originalNow;
  }
});
test("builds a complete grounded live-news digest when verifier is unavailable", () => {
  const fixedNow = Date.parse("2026-12-22T07:00:00Z");
  const originalNow = Date.now;
  Date.now = () => fixedNow;
  try {
    const source = {
      title: "Supreme Court gets two new judges, reaches full sanctioned strength of 38",
      content: "Supreme Court gets two new judges, reaches full sanctioned strength of 38. The appointments were notified by the government today. You are logged in Loading... LOGOUT You don't have any Active Subscription. Subscribe now.",
      url: "https://www.thehindu.com/news/national/supreme-court-gets-two-new-judges/article-test.ece",
      provider: "The Hindu — National",
      publishedAt: new Date(fixedNow - 5 * 60_000).toISOString(),
    };
    assert.equal(isRelevantAgentSource(source, "India latest news today"), true);
    const answer = buildNewsDigestAnswer({
      objective: "India latest news today",
      toolResults: [{ name: "search_web", result: { results: [source, { ...source }] } }],
    });
    assert.match(answer, /Supreme Court gets two new judges/);
    assert.match(answer, /\*\*\[राजनीति\] Supreme Court gets two new judges[^\n]*\*\* — \[मूल खबर पढ़ें\]\(https:\/\/www\.thehindu\.com/);
    assert.doesNotMatch(answer, /\*\*\[Supreme Court gets two new judges/);
    assert.match(answer, /https:\/\/www\.thehindu\.com/);
    assert.match(answer, /IST/);
    assert.doesNotMatch(answer, /स्रोत-अंश|appointments were notified by the government today/);
    assert.equal((answer.match(/Supreme Court gets two new judges/g) || []).length, 1);
    assert.doesNotMatch(answer, /आंशिक परिणाम/);
  } finally {
    Date.now = originalNow;
  }
});

test("does not fabricate a news digest without relevant fresh evidence", () => {
  const answer = buildNewsDigestAnswer({
    objective: "India latest news today",
    toolResults: [{ name: "search_web", result: { results: [{
      title: "World News Today Updates & Daily Headlines | Fox News",
      content: "Same Feed — New Name For You is now My News with personalized stories.",
      url: "https://www.foxnews.com/world",
      provider: "Tavily",
      publishedAt: new Date().toISOString(),
    }] } }],
  });
  assert.equal(answer, "");
});


test("Rajasthan live-news filtering rejects unrelated national stories and accepts Jaipur reports", () => {
  const now = Date.parse("2026-12-22T07:00:00Z");
  const originalNow = Date.now;
  Date.now = () => now;
  try {
    const objective = "Rajasthan Jaipur India latest news today";
    const unrelated = {
      title: "Pipeline leak reported near Cochin Shipyard amid water shortage in Kochi",
      content: "A pipeline leak was reported near Cochin Shipyard in Kochi and repair work is underway after a major water shortage affected nearby residents.",
      url: "https://www.thehindu.com/news/national/kerala/pipeline-leak/article71844048.ece",
      provider: "The Hindu — National",
      publishedAt: "2026-12-22T06:56:44Z",
    };
    const regional = {
      title: "Jaipur civic body announces new traffic diversion plan",
      content: "Jaipur civic officials in Rajasthan announced a new traffic diversion plan for the city centre. The plan will be implemented from tomorrow.",
      url: "https://www.thehindu.com/news/national/rajasthan/jaipur-traffic-plan/article71844049.ece",
      provider: "The Hindu — National",
      publishedAt: "2026-12-22T06:50:00Z",
    };
    assert.equal(isRelevantAgentSource(unrelated, objective), false);
    assert.equal(isRelevantAgentSource(regional, objective), true);
    assert.deepEqual(filterRelevantAgentSources([unrelated, regional], objective), [regional]);
  } finally {
    Date.now = originalNow;
  }
});

test("builds up to ten distinct clean news headlines and removes publisher page boilerplate", () => {
  const fixedNow = Date.parse("2026-12-22T07:00:00Z");
  const originalNow = Date.now;
  Date.now = () => fixedNow;
  try {
    const sources = Array.from({ length: 10 }, (_, index) => ({
      title: "India government announces national infrastructure update " + (index + 1),
      content: "India government announces national infrastructure update " + (index + 1) + ". Officials released details about the programme and its implementation across multiple Indian states. You are logged in Loading... LOGOUT You don't have any Active Subscription. Subscribe now.",
      url: "https://www.thehindu.com/news/national/india-infrastructure-update-" + (index + 1) + "/article" + (71844050 + index) + ".ece",
      provider: "The Hindu — National",
      publishedAt: new Date(fixedNow - (index + 1) * 60_000).toISOString(),
    }));
    sources.push({ ...sources[0], url: sources[0].url + "?utm_source=duplicate" });
    const answer = buildNewsDigestAnswer({
      objective: "mujhe aaj India ki top 10 news batao live",
      toolResults: [{ name: "search_web", result: { results: sources } }],
    });
    assert.match(answer, /1 खबरें मिलीं/);
    assert.match(answer, /सभी 10 खबरें एक ही प्रकाशक \(The Hindu\) से मिली हैं/);
    assert.match(answer, /अंग्रेज़ी स्रोतों का हिन्दी अनुवाद\/सारांश इस सुरक्षित fallback में उपलब्ध नहीं है/);
    assert.equal((answer.match(/\*\*\[राजनीति\] India government announces national infrastructure update[^\n]*\*\* — \[मूल खबर पढ़ें\]/g) || []).length, 10);
    assert.doesNotMatch(answer, /Officials released details about the programme/);
    assert.doesNotMatch(answer, /\*\*\[India government announces national infrastructure update/);
    assert.doesNotMatch(answer, /You are logged in|Loading|LOGOUT|Active Subscription|Subscribe now/);
    assert.doesNotMatch(answer, /आंशिक परिणाम|verdict PARTIAL/i);
  } finally {
    Date.now = originalNow;
  }
});

test("balances headlines across publishers and assigns Hindi topic categories", () => {
  const fixedNow = Date.parse("2026-12-22T07:00:00Z");
  const originalNow = Date.now;
  Date.now = () => fixedNow;
  try {
    const sources = [
      ...Array.from({ length: 4 }, (_, index) => ({
        title: "Jaipur officials announce new city policy update " + index,
        content: "Jaipur Rajasthan officials announced a new city policy update with implementation details for residents across the district.",
        url: "https://www.amarujala.com/rajasthan/jaipur/policy-" + index,
        provider: "Amar Ujala — Jaipur",
        publishedAt: new Date(fixedNow - (index + 1) * 60_000).toISOString(),
      })),
      ...Array.from({ length: 4 }, (_, index) => ({
        title: "Jaipur Rajasthan officials announce public development project " + index,
        content: "Jaipur Rajasthan officials announced a public development project and infrastructure update for the city.",
        url: "https://api.livehindustan.com/feeds/rss/rajasthan/jaipur/project-" + index,
        provider: "Live Hindustan — Jaipur",
        language: "hi",
        publishedAt: new Date(fixedNow - (index + 5) * 60_000).toISOString(),
      })),
    ];
    const answer = buildNewsDigestAnswer({
      objective: "Rajasthan Jaipur latest news today",
      toolResults: [{ name: "search_web", result: { results: sources } }],
    });
    assert.match(answer, /प्रकाशक: Amar Ujala, Live Hindustan/);
    assert.match(answer, /\[राजस्थान\]/);
    const amarCount = (answer.match(/Amar Ujala — Jaipur/g) || []).length;
    const liveHindustanCount = (answer.match(/Live Hindustan — Jaipur/g) || []).length;
    assert.ok(amarCount > 0 && liveHindustanCount > 0);
    assert.ok(Math.abs(amarCount - liveHindustanCount) <= 1);
  } finally {
    Date.now = originalNow;
  }
});

test("partial recovery removes subscription and login boilerplate from publisher snippets", async () => {
  const { buildPartialRecoveryAnswer } = await import("../lib/orion-agent-recovery.mjs");
  const now = Date.parse("2026-12-22T07:00:00Z");
  const originalNow = Date.now;
  Date.now = () => now;
  try {
    const answer = buildPartialRecoveryAnswer({
      failureStage: "verification",
      objective: "India latest news today",
      toolResults: [{ name: "search_web", result: { results: [{
        title: "India government announces new public transport programme",
        content: "The government announced a new public transport programme across Indian states. You are logged in Loading... LOGOUT Subscribe now.",
        url: "https://www.thehindu.com/news/national/transport/article71844060.ece",
        provider: "The Hindu — National",
        publishedAt: "2026-12-22T06:55:00Z",
      }] } }],
    });
    assert.match(answer, /public transport programme/);
    assert.doesNotMatch(answer, /You are logged in|Loading|LOGOUT|Subscribe now/);
  } finally {
    Date.now = originalNow;
  }
});


test("Rajasthan regional Hindi RSS headlines are accepted while non-Rajasthan stories are rejected", () => {
  const now = Date.parse("2026-12-22T07:00:00Z");
  const originalNow = Date.now;
  Date.now = () => now;
  try {
    const objective = "Rajasthan Jaipur India latest news today";
    const jaipurHindi = {
      title: "जयपुर में नगर निगम ने नई यातायात योजना की घोषणा की",
      content: "जयपुर नगर निगम ने शहर में नई यातायात योजना की घोषणा की। राजस्थान में इसे कल से लागू किया जाएगा।",
      url: "https://www.amarujala.com/rss/jaipur.xml/news/jaipur-traffic-plan",
      provider: "Amar Ujala — Jaipur",
      publishedAt: "2026-12-22T06:45:00Z",
    };
    const unrelated = {
      title: "Kochi pipeline leak reported near shipyard",
      content: "Water supply disruption reported near Cochin Shipyard in Kerala.",
      url: "https://www.amarujala.com/kerala/kochi-pipeline-leak",
      provider: "Amar Ujala — Rajasthan",
      publishedAt: "2026-12-22T06:45:00Z",
    };
    assert.equal(isRelevantAgentSource(jaipurHindi, objective), true);
    assert.equal(isRelevantAgentSource(unrelated, objective), false);
    assert.deepEqual(filterRelevantAgentSources([unrelated, jaipurHindi], objective), [jaipurHindi]);
  } finally {
    Date.now = originalNow;
  }
});

test("regional Hindi event words do not depend on ASCII word boundaries", () => {
  const article = {
    title: "राजस्थान सरकार ने नई नीति की घोषणा की",
    content: "राजस्थान सरकार ने आज नई नीति की घोषणा की और इसे सभी जिलों में लागू किया जाएगा।",
    url: "https://www.livehindustan.com/rajasthan/jaipur/story-example.html",
    provider: "Live Hindustan — Rajasthan",
    publishedAt: "2026-12-22T06:45:00Z",
  };
  assert.equal(isRelevantAgentSource(article, "Rajasthan latest news today"), true);
});


test("news digest strips leaked inline CSS from publisher article text", () => {
  const fixedNow = Date.parse("2026-12-22T07:00:00Z");
  const originalNow = Date.now;
  Date.now = () => fixedNow;
  try {
    const source = {
      title: "Jaipur civic body announces new traffic diversion plan",
      content: `Jaipur civic officials announced a new traffic diversion plan for the city centre. The plan starts tomorrow.");background-repeat:no-repeat;background-position:right 5px center;background-size:9px 6px;border:solid 1px #e5e7eb`,
      url: "https://www.amarujala.com/jaipur/news/jaipur-traffic-plan",
      provider: "Amar Ujala — Jaipur",
      publishedAt: "2026-12-22T06:50:00Z",
    };
    const answer = buildNewsDigestAnswer({
      objective: "Rajasthan Jaipur latest news today",
      toolResults: [{ name: "search_web", result: { results: [source] } }],
    });
    assert.match(answer, /traffic diversion plan/);
    assert.doesNotMatch(answer, /background-repeat|background-position|background-size|#e5e7eb/);
  } finally {
    Date.now = originalNow;
  }
});


test("news digest removes repeated headlines, publisher branding and leaked footer fragments", () => {
  const fixedNow = Date.parse("2026-12-22T07:00:00Z");
  const originalNow = Date.now;
  Date.now = () => fixedNow;
  try {
    const title = "Supreme Court gets two new judges, reaches full sanctioned strength of 38";
    const source = {
      title,
      content: title + ". " + title + ". The appointments were notified by the government today. The Hindu footer{color:#333;background-repeat:no-repeat} India News - The Indian Express",
      url: "https://www.thehindu.com/news/national/supreme-court-judges/article-test.ece",
      provider: "The Hindu — National",
      publishedAt: new Date(fixedNow - 5 * 60_000).toISOString(),
    };
    const answer = buildNewsDigestAnswer({
      objective: "India latest news today",
      toolResults: [{ name: "search_web", result: { results: [source] } }],
    });
    assert.equal((answer.match(/Supreme Court gets two new judges/g) || []).length, 1);
    assert.doesNotMatch(answer, /appointments were notified by the government today|स्रोत-अंश/);
    assert.match(answer, /IST/);
    assert.doesNotMatch(answer, /The Hindu footer|background-repeat|Indian Express/);
  } finally {
    Date.now = originalNow;
  }
});


test("news digest never pads with multiple stories from the same canonical publisher", () => {
  const fixedNow = Date.parse("2026-12-26T03:00:00Z");
  const originalNow = Date.now;
  Date.now = () => fixedNow;
  try {
    const stories = [
      { title: "English headline from Hindustan Times about a new national policy", content: "The government announced a new national policy and published implementation details for Indian states.", url: "https://www.hindustantimes.com/india-news/policy-one", provider: "Hindustan Times — India", language: "en", publishedAt: "2026-12-26T02:50:00Z" },
      { title: "हिन्दी खबर: सरकार ने नई राष्ट्रीय योजना की घोषणा की", content: "सरकार ने नई राष्ट्रीय योजना की घोषणा की। योजना के तहत राज्यों को सहायता दी जाएगी।", url: "https://www.hindustantimes.com/india-news/policy-two", provider: "Hindustan Times — India", language: "hi", publishedAt: "2026-12-26T02:55:00Z" },
      { title: "BBC Hindi reports a new national development programme", content: "A new national development programme was announced by officials today with details for state governments.", url: "https://www.bbc.com/hindi/articles/example", provider: "BBC Hindi", language: "hi", publishedAt: "2026-12-26T02:40:00Z" },
    ];
    const answer = buildNewsDigestAnswer({
      objective: "India top 5 latest news today",
      toolResults: [{ name: "search_web", result: { results: stories } }],
    });
    assert.match(answer, /2 खबरें मिलीं/);
    assert.match(answer, /Hindustan Times, BBC/);
    assert.match(answer, /हिन्दी खबर: सरकार ने नई राष्ट्रीय योजना/);
    assert.doesNotMatch(answer, /English headline from Hindustan Times/);
  } finally {
    Date.now = originalNow;
  }
});
