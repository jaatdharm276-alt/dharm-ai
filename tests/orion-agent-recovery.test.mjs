import test from "node:test";
import assert from "node:assert/strict";
import { buildPartialRecoveryAnswer } from "../lib/orion-agent-recovery.mjs";

test("withholds an unverified draft when a later agent step fails", () => {
  const answer = buildPartialRecoveryAnswer({ draft: "The calculation result is 42." });
  assert.ok(!answer.includes("The calculation result is 42."));
  assert.ok(answer.includes("कोई पूरा परिणाम उपलब्ध नहीं है"));
});

test("summarizes completed calculation results without raw JSON", () => {
  const answer = buildPartialRecoveryAnswer({
    failureStage: "finalization",
    toolResults: [{ name: "calculate", result: { result: 42 } }],
  });
  assert.ok(answer.includes("calculate"));
  assert.ok(answer.includes("42"));
  assert.ok(answer.includes("दोबारा प्रयास"));
  assert.ok(!answer.includes('"result":'));
});

test("renders web sources as readable titles and links without asserting snippets", () => {
  const answer = buildPartialRecoveryAnswer({
    failureStage: "finalization",
    toolResults: [{
      name: "search_web",
      result: { results: [{ title: "Industry 5.0 report", url: "https://example.org/report", content: "Relevant research excerpt" }] },
    }],
  });
  assert.ok(answer.includes("Industry 5.0 report"));
  assert.ok(answer.includes("https://example.org/report"));
  assert.ok(answer.includes("Relevant research excerpt"));
  assert.ok(answer.includes("स्वतंत्र रूप से सत्यापित नहीं"));
  assert.ok(answer.includes("इन्हें स्वतंत्र रूप से सत्यापित तथ्य न मानें"));
  assert.ok(!answer.includes('"results":'));
});

test("does not invent a result when no partial work exists", () => {
  const answer = buildPartialRecoveryAnswer();
  assert.ok(answer.includes("पूरा नहीं कर पाया"));
  assert.ok(!answer.includes("successfully completed"));
});

test("ignores malformed tool result entries", () => {
  const answer = buildPartialRecoveryAnswer({ toolResults: [null, {}, { name: "search_web" }] });
  assert.ok(answer.includes("कोई पूरा परिणाम उपलब्ध नहीं है"));
});

test("explains a failed web search instead of returning an empty recovery message", () => {
  const answer = buildPartialRecoveryAnswer({
    draft: "The movie budget may be around ₹100 crore.",
    toolResults: [{
      name: "search_web",
      result: { error: "Tavily HTTP 429; Bing RSS returned no topic-relevant sources." },
    }],
    failureStage: "tool",
  });
  assert.ok(answer.trim().length > 0);
  assert.match(answer, /वेब खोज पूरी नहीं हो सकी/);
  assert.match(answer, /Tavily HTTP 429/);
  assert.doesNotMatch(answer, /₹100 crore/);
});

test("reports search links without claiming that the facts were verified", () => {
  const answer = buildPartialRecoveryAnswer({
    toolResults: [{
      name: "search_web",
      result: { results: [{ title: "Example source", url: "https://example.com", snippet: "Relevant detail" }] },
    }],
    failureStage: "verification",
  });
  assert.match(answer, /स्वतंत्र रूप से सत्यापित नहीं/);
  assert.match(answer, /https:\/\/example.com/);
});


test("DHARM recovery uses DHARM branding and filters unrelated web results", () => {
  const answer = buildPartialRecoveryAnswer({
    brand: "DHARM AI",
    objective: "India latest news today",
    failureStage: "verification",
    toolResults: [{
      name: "search_web",
      result: { results: [
        { title: "BTAO no terminal policy downtown Bacolod", url: "https://example.org/bacolod", content: "local transport policy" },
        { title: "India government announces major public infrastructure policy", url: "https://example.org/india/news/major-policy-announcement", provider: "Google News RSS", content: "India national government officials announced a major new policy for public infrastructure and transport across several states.", publishedAt: new Date(Date.now() - 60_000).toISOString() },
      ] },
    }],
  });
  assert.match(answer, /DHARM AI verification चरण पूरा नहीं कर पाया/);
  assert.doesNotMatch(answer, /ORION/);
  assert.match(answer, /major-policy-announcement/);
  assert.doesNotMatch(answer, /bacolod/);
});

test("ORION recovery branding remains unchanged for ORION callers", () => {
  const answer = buildPartialRecoveryAnswer({ failureStage: "verification" });
  assert.match(answer, /ORION/);
});

test("shows publisher-attributed excerpt and publication time after verifier failure", () => {
  const publishedAt = new Date(Date.now() - 60_000).toISOString();
  const answer = buildPartialRecoveryAnswer({
    brand: "DHARM AI",
    objective: "India latest news today",
    failureStage: "verification",
    verificationDiagnostic: { kind: "provider_error", code: "GROQ_PROVIDER_UNAVAILABLE", status: 503 },
    toolResults: [{
      name: "search_web",
      result: { results: [{
        title: "India Parliament reports a policy update",
        url: "https://www.thehindu.com/news/national/example/article123.ece",
        provider: "The Hindu — National",
        publishedAt,
        content: "The publisher page reports a policy update in Parliament and provides details about the announcement.",
      }] },
    }],
  });
  assert.match(answer, /The Hindu|Parliament/);
  assert.ok(answer.includes(publishedAt));
  assert.match(answer, /स्रोत का अंश/);
  assert.match(answer, /स्वतंत्र रूप से सत्यापित नहीं/);
  assert.match(answer, /GROQ_PROVIDER_UNAVAILABLE/);
  assert.match(answer, /HTTP 503/);
  assert.doesNotMatch(answer, /unverified factual draft/i);
});

test("decodes HTML entities and removes repeated headline text from recovery excerpts", () => {
  const answer = buildPartialRecoveryAnswer({
    failureStage: "verification",
    objective: "World international latest news today",
    toolResults: [{
      name: "search_web",
      result: { results: [{
        title: "Global summit begins",
        url: "https://www.bbc.com/news/world-example",
        provider: "BBC World",
        publishedAt: new Date(Date.now() - 60_000).toISOString(),
        content: "Global summit begins. Global summit begins &amp; leaders discuss the issue. Global summit begins &amp; leaders discuss the issue. Officials expect talks to continue.",
      }] },
    }],
    verificationDiagnostic: { kind: "verdict", verdict: "PARTIAL", findings: '{"verdict":"PARTIAL","answer":"internal raw verifier payload"}' },
  });
  assert.match(answer, /leaders discuss the issue/);
  assert.match(answer, /Global summit begins & leaders/);
  assert.doesNotMatch(answer, /&amp;|&#0*39;|internal raw verifier payload|\\"verdict\\"/);
  assert.match(answer, /verdict PARTIAL/);
});
