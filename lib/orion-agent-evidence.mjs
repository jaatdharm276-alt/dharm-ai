const STOP_WORDS = new Set([
  "the", "and", "for", "with", "from", "into", "about", "compare", "comparison",
  "explain", "their", "this", "that", "which", "what", "when", "where", "how",
  "भारत", "और", "में", "की", "के", "का", "को", "से", "पर", "तक", "लिए", "बताओ",
  "करो", "साथ", "सभी", "एक", "दो", "तीन", "तुलना", "समझाओ", "क्या", "कौन",
  // Common Hinglish request words are not topical evidence.
  "aaj", "aj", "ki", "ke", "ka", "ko", "se", "mein", "me", "saath", "batao",
  "bataye", "dikhao", "mujhe", "mere", "liye", "sources", "source", "latest", "today", "aaj", "aj", "videsh", "videshon", "duniya", "vishwa",
]);

function clean(value, max = 900) {
  return typeof value === "string"
    ? value.replace(/\s+/g, " ").replace(/\[\[?\d+\]?\]/g, "").replace(/\(\s*\d+\s*\)/g, "").trim().slice(0, max)
    : "";
}

function tokens(value) {
  const words = String(value || "").toLowerCase().match(/[a-z0-9]+(?:\.[0-9]+)?|[\u0900-\u097f]{2,}/g) || [];
  return new Set(words
    .map((word) => /^(?:headline|headlines|breaking)$/.test(word) ? "news" : word)
    .filter((word) => !STOP_WORDS.has(word) && (word.length > 2 || /^\d/.test(word))));
}

export function buildObjectiveSearchQuery(objective, proposedQuery = "") {
  const task = clean(objective, 320);
  const proposed = clean(proposedQuery, 220);
  const hindiToEnglish = [["भारत", "India"], ["जापान", "Japan"], ["रोबोटिक्स", "robotics"], ["स्वचालन", "automation"], ["विदेश", "international world"], ["विदेशों", "international world"], ["दुनिया", "world"], ["विश्व", "world"], ["राजस्थान", "Rajasthan"], ["जयपुर", "Jaipur"]];
  const hinglishExpansions = /\b(?:videsh|videshon)\b/i.test(task) ? "international world" : /\b(?:duniya|vishwa)\b/i.test(task) ? "world" : /\b(?:rajasthan|jaipur)\b/i.test(task) ? "Rajasthan Jaipur India" : "";
  const translated = hindiToEnglish.filter(([hindi]) => task.includes(hindi)).map(([, english]) => english);
  const objectiveTokens = tokens(task);
  const proposedTokens = [...tokens(proposed)];
  const overlappingTokens = proposedTokens.filter((word) => objectiveTokens.has(word));
  const minimumOverlap = Math.min(2, Math.ceil(proposedTokens.length * 0.6));
  const alignedProposal = proposedTokens.length > 0 && overlappingTokens.length >= minimumOverlap
    ? proposed
    : "";
  return [task, translated.join(" "), hinglishExpansions, alignedProposal].filter(Boolean).join(" ").slice(0, 500);
}


const NEWS_INTENT = /(?:\b(?:news|headlines|breaking|latest|live|today)\b|खबर|समाचार|न्यूज़|न्यूज|ताज़ा|आज की)/i;
const NEWS_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export function isCurrentNewsObjective(objective = "") {
  return NEWS_INTENT.test(String(objective || ""));
}

function extractPublishedAt(source) {
  const candidates = [source?.publishedAt, source?.published_at, source?.publishedDate, source?.published_date, source?.date, source?.timestamp];
  for (const value of candidates) {
    if (typeof value === "number" && Number.isFinite(value)) {
      const date = new Date(value < 1e12 ? value * 1000 : value);
      if (!Number.isNaN(date.getTime())) return date;
    }
    if (typeof value === "string" && value.trim()) {
      const date = new Date(value);
      if (!Number.isNaN(date.getTime())) return date;
    }
  }
  const text = [source?.title, source?.content, source?.snippet, source?.description].filter(Boolean).join(" ");
  const match = text.match(/\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(20\d{2})\b|\b(20\d{2})-(\d{2})-(\d{2})\b/i);
  if (!match) return null;
  const parsed = match[1]
    ? new Date(match[1] + " " + match[2] + " " + match[3] + " 12:00:00 GMT")
    : new Date(Date.UTC(Number(match[4]), Number(match[5]) - 1, Number(match[6]), 12));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function isFreshAgentNewsSource(source, now = Date.now(), maxAgeMs = NEWS_WINDOW_MS) {
  const publishedAt = extractPublishedAt(source);
  // A current-news result without any publication date is not sufficient evidence of freshness.
  if (!publishedAt) return false;
  const age = now - publishedAt.getTime();
  return age >= -24 * 60 * 60 * 1000 && age <= maxAgeMs;
}

function isPlausibleNewsArticle(source) {
  let url;
  try {
    url = new URL(String(source?.url || ""));
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;

  const host = url.hostname.toLowerCase().replace(/^(?:www|api)\./, "");
  const blockedHosts = [
    "youtube.com", "youtu.be", "facebook.com", "fb.com", "instagram.com",
    "tiktok.com", "x.com", "twitter.com", "linkedin.com", "reddit.com",
    "google.com", "translate.google.co.in", "wikipedia.org", "britannica.com",
  ];
  if (blockedHosts.some((blocked) => host === blocked || host.endsWith("." + blocked))) return false;

  const path = url.pathname.replace(/\/+$/, "");
  if (!path || path === "" || /^\/(?:about|about-us|home|index|channel|watch|search|world|world-news|news|latest|latest-news|india|india-news|rajasthan|jaipur|place|category|topics?)$/i.test(path)) return false;
  if (/^\/(?:place|category|topics?)(?:\/|$)/i.test(path)) return false;
  const title = clean(source?.title || "", 220);
  const body = clean([source?.content, source?.snippet, source?.description].filter(Boolean).join(" "), 1200);
  // Reject generic section pages and evergreen explainers, even when a
  // provider incorrectly attaches a recent timestamp to the page.
  if (title.length < 18 || body.length < 50) return false;
  if (/^(?:youtube|facebook|instagram|tiktok|twitter|x|linkedin)(?:\s*[-|:]|$)/i.test(title)) return false;
  if (/^(?:world news today updates|latest world news|world news|india news|rajasthan(?:\s*[-|:]|$)|jaipur(?:\s*[-|:]|$)|rajasthan\s*\|\s*history|.*history, map, capital, population)/i.test(title)) return false;
  if (/\b(?:history|map|capital|population|facts|overview|travel guide|what to know)\b/i.test(title)) return false;
  return true;
}

export function isRelevantAgentSource(source, objective) {
  const target = tokens(objective);
  const title = clean(source?.title || "", 220);
  const body = clean([source?.content, source?.snippet, source?.description].filter(Boolean).join(" "), 1800);
  const evidence = tokens([title, body].join(" "));
  if (!target.size || !evidence.size) return false;

  // Apply article-quality checks to every current-news request, including
  // Hinglish prompts without an explicit country. This blocks video/profile
  // pages and generic landing pages from being exposed as news sources.
  if (isCurrentNewsObjective(objective)) {
    if (!isPlausibleNewsArticle(source)) return false;
    const knownProviders = new Set(["Tavily", "Bing RSS", "Bing HTML", "Google News RSS", "Google News RSS Hindi", "DuckDuckGo HTML", "The Hindu — National", "The Hindu — World", "The Indian Express — India", "Press Information Bureau", "BBC World", "GDELT", "Amar Ujala — Rajasthan", "Amar Ujala — Jaipur", "Live Hindustan — Rajasthan", "Live Hindustan — Jaipur", "Hindustan Times — India", "Hindustan Times — World", "Hindustan Times — Jaipur", "BBC Hindi", "Live Hindustan — National", "Live Hindustan — International", "Aaj Tak"]);
    if (source?.provider && !knownProviders.has(String(source.provider))) return false;
  }

  const internationalNewsObjective = isCurrentNewsObjective(objective) && /\b(?:world|international|global|foreign|abroad|videsh|videshon|duniya|vishwa)\b|विदेश|दुनिया|विश्व|अंतरराष्ट्रीय/i.test(String(objective || ""));
  if (internationalNewsObjective) {
    const provider = String(source?.provider || "");
    if (!isPlausibleNewsArticle(source)) return false;
    if (!["BBC World", "BBC Hindi", "Hindustan Times — World", "Live Hindustan — International", "The Hindu — World", "GDELT", "Tavily", "Bing RSS", "Bing HTML", "Google News RSS", "Google News RSS Hindi", "DuckDuckGo HTML"].includes(provider)) return false;
    if (!/\b(?:reports?|reported|announces?|announced|approves?|approved|launch(?:es|ed)?|opens?|closed|closes?|orders?|ordered|calls?|meets?|meeting|resigns?|arrest(?:s|ed)?|detains?|detained|killed|injured|dies?|died|wins?|won|loses?|lost|election|minister|ministry|government|court|parliament|president|policy|bill|budget|earthquake|cyclone|incident|attack|crash|fire|flood|strike|protest|verdict|ruling|summit|talks|war|ceasefire|sanctions|संयुक्त राष्ट्र|बैठक|घोषणा|सरकार|चुनाव|गिरफ्तार|मौत|मारे|घायल|फैसला|आदेश|युद्ध|हमला)\b/i.test(title)) return false;
    return true;
  }

  if (isCurrentNewsObjective(objective) && /(?:\brajasthan\b|\bjaipur\b|राजस्थान|जयपुर)/i.test(String(objective || ""))) {
    let url;
    try { url = new URL(String(source?.url || "")); } catch { return false; }
    const regionalEvidence = /\b(?:rajasthan|jaipur)\b|राजस्थान|जयपुर/i.test([title, body, url.hostname, url.pathname].join(" "));
    const eventEvidence = /\b(?:reports?|reported|announces?|announced|approves?|approved|launch(?:es|ed)?|opens?|closed|closes?|orders?|ordered|meets?|meeting|resigns?|arrest(?:s|ed)?|detains?|detained|killed|injured|dies?|died|wins?|won|election|minister|ministry|government|court|policy|budget|weather|incident|attack|crash|fire|flood|strike|protest|verdict|ruling|news)\b|खबर|समाचार|घोषणा|सरकार|मंत्री|चुनाव|गिरफ्तार|मौत|घायल|बैठक|फैसला|आदेश|शुरू|बंद|जीत|हार/i.test(title);
    if (!regionalEvidence || !eventEvidence || !isPlausibleNewsArticle(source)) return false;
    const provider = String(source?.provider || "");
    const knownProviders = new Set(["Tavily", "Bing RSS", "Bing HTML", "Google News RSS", "Google News RSS Hindi", "DuckDuckGo HTML", "The Hindu — National", "The Hindu — World", "The Indian Express — India", "Press Information Bureau", "BBC World", "GDELT", "Amar Ujala — Rajasthan", "Amar Ujala — Jaipur", "Live Hindustan — Rajasthan", "Live Hindustan — Jaipur", "Hindustan Times — India", "Hindustan Times — World", "Hindustan Times — Jaipur", "BBC Hindi", "Live Hindustan — National", "Live Hindustan — International", "Aaj Tak"]);
    return !provider || knownProviders.has(provider);
  }

  if (isCurrentNewsObjective(objective) && /\b(?:india|indian|भारत)\b/i.test(String(objective || ""))) {
    let url;
    try { url = new URL(String(source?.url || "")); } catch { return false; }
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const pathAndHost = host + url.pathname;
    const indiaPublisherHost = /(?:^|\.)(?:thehindu\.com|indianexpress\.com|pib\.gov\.in|pti\.in)$/i.test(host);
    const regionalEvidence = /\b(?:rajasthan|jaipur)\b|राजस्थान|जयपुर/i.test([title, body, pathAndHost].join(" "));
    const countryEvidence = indiaPublisherHost || regionalEvidence || /\b(?:india|indian|भारत)\b/i.test([title, body, pathAndHost].join(" "));
    const newsEventEvidence =
      /\b(?:news|headlines?|breaking|reports?|reported|announces?|announced|approves?|approved|launch(?:es|ed)?|opens?|closed|closes?|orders?|ordered|calls?|meets?|meeting|resigns?|arrest(?:s|ed)?|detains?|detained|killed|injured|dies?|died|wins?|won|loses?|lost|election|minister|ministry|government|court|parliament|rajya\s+sabha|lok\s+sabha|vice\s+president|president|policy|bill|budget|cricket|match|earthquake|cyclone|weather|incident|attack|crash|fire|flood|strike|protest|verdict|ruling)\b/i.test(title) ||
      /(?:समाचार|खबर|घोषणा|मंजूर|सरकार|मंत्री|चुनाव|गिरफ्तार|मौत|मारे|घायल|बैठक|फैसला|आदेश|शुरू|बंद|जीत|हार)/i.test(title);
    const knownProviders = new Set(["Tavily", "Bing RSS", "Bing HTML", "Google News RSS", "Google News RSS Hindi", "DuckDuckGo HTML", "The Hindu — National", "The Hindu — World", "The Indian Express — India", "Press Information Bureau", "BBC World", "GDELT", "Amar Ujala — Rajasthan", "Amar Ujala — Jaipur", "Live Hindustan — Rajasthan", "Live Hindustan — Jaipur", "Hindustan Times — India", "Hindustan Times — World", "Hindustan Times — Jaipur", "BBC Hindi", "Live Hindustan — National", "Live Hindustan — International", "Aaj Tak"]);
    const providerAllowed = !source?.provider || knownProviders.has(String(source.provider));
    // A broad India-news query must not accept arbitrary dated pages. Require
    // both an India-specific signal and an event/headline-like title.
    if (!countryEvidence || !newsEventEvidence || !providerAllowed || !isPlausibleNewsArticle(source)) return false;
    return true;
  }

  let overlap = 0;
  for (const word of target) if (evidence.has(word)) overlap += 1;
  const required = Math.min(3, Math.max(2, Math.ceil(target.size * 0.18)));
  return overlap >= required;
}

export function filterRelevantAgentSources(sources, objective) {
  const candidates = Array.isArray(sources) ? sources : [];
  return candidates.filter((source) => (!objective || isRelevantAgentSource(source, objective)) && (!isCurrentNewsObjective(objective) || isFreshAgentNewsSource(source)));
}

/** Enrich candidate pages before topical filtering so short search snippets do not discard useful pages. */
export async function enrichThenFilterAgentSources(sources, objective, enrich) {
  const candidates = Array.isArray(sources) ? sources : [];
  const enriched = typeof enrich === "function" ? await enrich(candidates) : candidates;
  return filterRelevantAgentSources(enriched, objective);
}

export function buildAgentEvidenceAnswer({ toolResults = [], failureCode = "GROQ_RATE_LIMITED", objective = "" } = {}) {
  const items = Array.isArray(toolResults) ? toolResults : [];
  const time = items.find((item) => item?.name === "get_india_datetime")?.result;
  const search = items.find((item) => item?.name === "search_web")?.result;
  const candidates = Array.isArray(search?.results) ? search.results : [];
  const sources = filterRelevantAgentSources(candidates, objective).slice(0, 3);
  const lines = [];

  if (time?.current) lines.push(`भारत में वर्तमान तारीख और समय: ${clean(time.current, 160)} (Asia/Kolkata)।`);

  if (sources.length) {
    lines.push("सवाल से संबंधित संभावित स्रोत मिले हैं। AI reasoning/verification विफल होने के कारण नीचे दिए गए स्रोतों से कोई तथ्यात्मक दावा यहाँ प्रस्तुत नहीं किया जा रहा:");
    for (const source of sources) {
      const label = clean(source.title, 180) || "वेब स्रोत";
      const url = clean(source.url, 500);
      if (url.startsWith("https://") || url.startsWith("http://")) lines.push(`- ${label}: ${url}`);
    }
  } else {
    lines.push("इस सवाल के मुख्य विषय से मेल खाने वाला पर्याप्त वेब प्रमाण नहीं मिला। सामान्य या असंबंधित पेजों को स्रोत के रूप में नहीं दिखाया गया।");
  }

  lines.push("", failureCode === "GROQ_RATE_LIMITED"
    ? "आंशिक परिणाम: AI provider की rate limit के कारण उत्तर का विश्लेषण और पूर्ण सत्यापन पूरा नहीं हो सका।"
    : "आंशिक परिणाम: AI का अगला reasoning चरण पूरा नहीं हो सका; इसलिए इसे पूर्ण सत्यापित उत्तर न मानें।");
  return lines.join("\n");
}

/**
 * Attach exact URLs from relevant search results to the final answer.
 * This cites retrieved search evidence; it does not claim the page was opened.
 */
export function appendRelevantSourceCitations(answer, toolResults = [], objective = "") {
  const text = String(answer || "").trim();
  const items = Array.isArray(toolResults) ? toolResults : [];
  const searchResults = items
    .filter((item) => item?.name === "search_web")
    .flatMap((item) => Array.isArray(item?.result?.results) ? item.result.results : []);
  const relevant = searchResults
    .filter((source) => filterRelevantAgentSources([source], objective).length > 0)
    .flatMap((source) => {
      try {
        const parsed = new URL(String(source?.url || ""));
        if (parsed.protocol !== "https:") return [];
        return [{ title: clean(source?.title, 160) || parsed.hostname, url: parsed.toString() }];
      } catch {
        return [];
      }
    });
  const seen = new Set();
  const unique = relevant.filter((source) => {
    if (seen.has(source.url)) return false;
    seen.add(source.url);
    return true;
  }).slice(0, 3);
  if (!unique.length) return text;
  // If the verifier already cited a retrieved source, do not append every
  // lexically related result (which can introduce low-quality mirrors).
  if (unique.some((source) => text.includes(source.url))) return text;
  const missing = unique;
  if (!missing.length) return text;
  const citationBlock = missing.map((source) => "- " + source.title + ": " + source.url).join("\n");
  return text + "\n\nस्रोत (प्राप्त वेब खोज परिणाम):\n" + citationBlock;
}
function cleanNewsExcerpt(value, title = "") {
  let text = String(value || "")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&#x0*27;|&apos;/gi, "'")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/footer\s*\{[\s\S]*$/i, " ")
    .replace(/(?:^|\s)(?:footer|header|sidebar)\s*\{[\s\S]*$/i, " ")
    .replace(/\s+/g, " ")
    .trim();
  // Search/RSS descriptions often concatenate the headline, body and publisher
  // branding. Remove every repeated headline occurrence from the excerpt.
  const normalizedTitle = String(title || "").replace(/\s+/g, " ").trim();
  if (normalizedTitle.length >= 12) {
    const escapedTitle = [...normalizedTitle].map((char) => "\\^$.*+?()[]{}|".includes(char) ? "\\" + char : char).join("");
    text = text.replace(new RegExp(escapedTitle, "giu"), " ");
  }
  text = text
    .replace(/\b(?:the hindu|india news\s*[-–—]\s*the indian express|the indian express|amar ujala hindi news live|amar ujala|live hindustan)\b/gi, " ")
    .replace(/\b(?:you are logged in|loading\.{0,3}|logout|log out|subscribe now|you don.t have any active subscription|subscribed with another email|sign in to continue|accept cookies|cookie preferences|advertisement|read more|click here)\b[\s\S]*$/i, " ")
    .replace(/\s+/g, " ")
    .trim();
  const cssStart = text.search(/(?:background(?:-[a-z-]+)?|border(?:-[a-z-]+)?|font(?:-[a-z-]+)?|margin|padding|display|position|box-shadow|line-height|text-align)\s*:/i);
  if (cssStart >= 0) text = text.slice(0, cssStart).trim();
  const parts = text.split(/(?<=[.!?।])\s+/u);
  const seen = new Set();
  return parts.filter((part) => {
    const key = part.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    if (!key || key.length < 20 || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).join(" ").slice(0, 300);
}

function getHindiNewsCategory(source) {
  const text = [source?.title, source?.content, source?.url].filter(Boolean).join(" ").toLowerCase();
  if (/rajasthan|jaipur|राजस्थान|जयपुर|जोधपुर|अजमेर|कोटा|उदयपुर/.test(text)) return "राजस्थान";
  if (/world|international|global|विदेश|दुनिया|अंतरराष्ट्रीय|विश्व/.test(text)) return "अंतरराष्ट्रीय";
  if (/sport|cricket|football|olympic|खेल|क्रिकेट|मैच|टूर्नामेंट/.test(text)) return "खेल";
  if (/business|econom|market|stock|finance|budget|व्यापार|अर्थव्यवस्था|बाज़ार|बजट|शेयर/.test(text)) return "अर्थव्यवस्था";
  if (/technology|tech|ai |artificial intelligence|cyber|science|तकनीक|टेक्नोलॉजी|विज्ञान|साइबर/.test(text)) return "तकनीक";
  if (/election|politic|parliament|minister|government|राजनीति|चुनाव|संसद|मंत्री|सरकार/.test(text)) return "राजनीति";
  return "राष्ट्रीय";
}

function cleanNewsSourceExcerpt(source) {
  const title = clean(source?.title, 220);
  const raw = cleanNewsExcerpt(source?.content || source?.snippet || source?.description || "", title);
  const isHindi = /[\u0900-\u097f]/.test(title) || /[\u0900-\u097f]/.test(raw);
  if (!isHindi || raw.length < 55 || raw.toLowerCase() === title.toLowerCase()) return "";
  return raw.slice(0, 240);
}

/** Safe deterministic fallback: publisher headlines/metadata, not independently fact-checked claims. */
export function buildCurrentNewsFallbackAnswer({ toolResults = [], searchObjective = "", message = "" } = {}) {
  // The expanded search objective carries the topical terms used by source
  // filtering; a short Hinglish chat prompt often contains no article topic.
  return buildNewsDigestAnswer({
    toolResults,
    objective: String(searchObjective || message || ""),
  });
}
export function buildNewsDigestAnswer({ toolResults = [], objective = "" } = {}) {
  if (!isCurrentNewsObjective(objective)) return "";
  const candidates = (Array.isArray(toolResults) ? toolResults : [])
    .filter((item) => item?.name === "search_web")
    .flatMap((item) => Array.isArray(item?.result?.results) ? item.result.results : []);
  const sources = filterRelevantAgentSources(candidates, objective);
  const seenUrls = new Set();
  const seenTitles = new Set();
  const requestedCountMatch = String(objective || "").match(/\btop\s*(\d{1,2})\b|\b(\d{1,2})\s*(?:news|headlines|खबरें|समाचार)\b/i);
  const requestedCount = Math.min(10, Math.max(1, Number(requestedCountMatch?.[1] || requestedCountMatch?.[2] || 10)));
  const deduplicated = sources.filter((source) => {
    try {
      const url = new URL(String(source?.url || ""));
      if (url.protocol !== "https:") return false;
      url.hash = "";
      for (const key of [...url.searchParams.keys()]) {
        if (/^(?:utm_.+|fbclid|gclid|ref|source)$/i.test(key)) url.searchParams.delete(key);
      }
      const urlKey = url.toString();
      const titleKey = clean(source?.title, 220).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
      if (!titleKey || seenUrls.has(urlKey) || seenTitles.has(titleKey)) return false;
      seenUrls.add(urlKey);
      seenTitles.add(titleKey);
      return true;
    } catch { return false; }
  });
  // Identify the actual publisher from the canonical article hostname.
  // Search-provider labels such as Tavily/Bing are not publisher identities.
  const publisherOf = (source) => {
    try {
      const host = new URL(String(source?.url || "")).hostname.toLowerCase().replace(/^(?:www|api)\./i, "");
      if (/(^|\.)bbc\.(com|co\.uk|in)$/.test(host)) return "BBC";
      if (/(^|\.)hindustantimes\.com$/.test(host)) return "Hindustan Times";
      if (/(^|\.)livehindustan\.com$/.test(host)) return "Live Hindustan";
      if (/(^|\.)amarujala\.com$/.test(host)) return "Amar Ujala";
      if (/(^|\.)thehindu\.com$/.test(host)) return "The Hindu";
      if (/(^|\.)indianexpress\.com$/.test(host)) return "The Indian Express";
      if (/(^|\.)aajtak\.in$/.test(host)) return "Aaj Tak";
      if (/(^|\.)pib\.gov\.in$/.test(host)) return "Press Information Bureau";
      if (/(^|\.)jagran\.com$/.test(host)) return "Dainik Jagran";
      if (/(^|\.)news18\.com$/.test(host)) return "News18";
      return host;
    } catch { return "अज्ञात प्रकाशक"; }
  };
  // Prefer original Hindi-language feeds, then newer stories. A digest must
  // never pad its requested count with repeated articles from one publisher.
  const remaining = [...deduplicated].sort((a, b) => {
    const hindiDelta = Number(b?.language === "hi") - Number(a?.language === "hi");
    if (hindiDelta) return hindiDelta;
    const aDate = extractPublishedAt(a)?.getTime() || 0;
    const bDate = extractPublishedAt(b)?.getTime() || 0;
    return bDate - aDate;
  });
  const unique = [];
  const seenPublishers = new Set();
  for (const source of remaining) {
    const publisher = publisherOf(source);
    if (seenPublishers.has(publisher)) continue;
    seenPublishers.add(publisher);
    unique.push(source);
    if (unique.length >= requestedCount) break;
  }
  if (!unique.length) return "";
  const publishers = [...new Set(unique.map(publisherOf))];
  const publisherNote = publishers.length === 1
    ? "केवल " + publishers[0] + " से एक प्रासंगिक खबर मिली; दूसरे प्रकाशकों की पर्याप्त सत्यापित खबरें उपलब्ध नहीं थीं।"
    : "प्रकाशक: " + publishers.join(", ") + "। अलग-अलग प्रकाशकों की मौजूदगी अपने-आप स्वतंत्र fact-check साबित नहीं करती।";
  const hasEnglishHeadlines = unique.some((source) => !/[\u0900-\u097f]/.test(clean(source?.title, 220)));
  const languageNote = hasEnglishHeadlines
    ? "कुछ मूल शीर्षक अंग्रेज़ी में हैं। सुरक्षित fallback में उनका अनुवाद नहीं किया गया; केवल मूल शीर्षक दिखाए गए हैं।"
    : "हिन्दी शीर्षक मूल publisher feed से लिए गए हैं; हिन्दी विवरण केवल तभी दिखेगा जब feed में उपलब्ध हो।";
  const lines = [
    "आज की ताज़ा खबरें — " + unique.length + " खबरें मिलीं:",
    publisherNote + " " + languageNote,
    unique.length < requestedCount
      ? "अभी " + unique.length + " ही प्रासंगिक और ताज़ा खबरें मिलीं; बाकी संख्या पूरी करने के लिए खबरें नहीं गढ़ी गईं।"
      : "",
  ].filter(Boolean);
  for (const source of unique) {
    const title = clean(source?.title, 220);
    if (!title) continue;
    const provider = clean(source?.provider, 80);
    const published = extractPublishedAt(source);
    const time = published ? new Intl.DateTimeFormat("en-IN", {
      timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit", hour12: true,
    }).format(published) + " IST" : "समय उपलब्ध नहीं";
    const language = source?.language === "hi" ? "हिन्दी" : source?.language === "en" ? "अंग्रेज़ी" : "मूल भाषा";
    const excerpt = cleanNewsSourceExcerpt(source);
    lines.push(
      "",
      "- **[" + getHindiNewsCategory(source) + "] " + title + "** — [मूल खबर पढ़ें](" + String(source.url).trim() + ")",
      [provider, time].filter(Boolean).join(" · "),
      excerpt ? "प्रकाशक का संक्षिप्त विवरण (" + language + "): " + excerpt : "इस खबर का अलग सारांश उपलब्ध नहीं है; मूल खबर खोलकर पढ़ें।"
    );
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
