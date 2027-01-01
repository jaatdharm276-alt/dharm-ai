import test from "node:test";
import assert from "node:assert/strict";
import { selectDharmTaskMode, shouldEscalateDharmAfterChat } from "../lib/dharm-task-mode.mjs";

test("keeps greetings and ordinary questions in Chat mode", () => {
  for (const message of ["नमस्ते", "तुम्हारे बारे में बताओ", "पानी का रासायनिक सूत्र क्या है?", "एक छोटी कहानी सुनाओ"]) {
    assert.equal(selectDharmTaskMode(message), "chat", message);
  }
});

test("automatically selects Agent for live, research and operational tasks", () => {
  for (const message of ["आज की live news बताओ", "भारत का आज का मौसम क्या है?", "GitHub PR #125 का audit करो", "मेरे app का production deployment verify करो"]) {
    assert.equal(selectDharmTaskMode(message), "agent", message);
  }
});

test("selects Agent for explicit multi-step implementation work", () => {
  assert.equal(selectDharmTaskMode("पूरे project को शुरू से अंत तक implement करो, tests के साथ और production-ready बनाओ"), "agent");
});

test("does not classify an empty message", () => {
  assert.equal(selectDharmTaskMode("  "), "chat");
});


test("automatically routes complex Hindi and English tasks to Agent without a manual mode choice", () => {
  for (const message of [
    "Please audit my repository and fix the security issue, then run tests",
    "Compare these three architectures and explain trade-offs with sources",
    "मेरे ऐप का ऑडिट करो, समस्या का कारण ढूँढो और टेस्ट के साथ ठीक करो",
    "इस विषय पर रिसर्च करो और भरोसेमंद स्रोतों से पुष्टि करो",
  ]) assert.equal(selectDharmTaskMode(message), "agent", message);
});

test("keeps ordinary technical definitions in Chat instead of over-routing", () => {
  for (const message of [
    "What is a database?",
    "Explain GitHub in simple words",
    "Production environment kya hota hai?",
    "What does Vercel do?",
  ]) assert.equal(selectDharmTaskMode(message), "chat", message);
});

test("routes explicit operations on technical systems to Agent", () => {
  for (const message of [
    "GitHub PR #167 ka audit karo",
    "Please verify my production deployment",
    "Neon database migration debug karo",
    "Inspect this repository and fix the failing tests",
  ]) assert.equal(selectDharmTaskMode(message), "agent", message);
});

test("escalates only clearly empty or uncertain DHARM Chat answers", () => {
  assert.equal(shouldEscalateDharmAfterChat("What is a database?", ""), true);
  assert.equal(shouldEscalateDharmAfterChat("What is a database?", "I don't know"), true);
  assert.equal(shouldEscalateDharmAfterChat("What is a database?", "A database stores and organizes data."), false);
  assert.equal(shouldEscalateDharmAfterChat("नमस्ते", "मुझे नहीं पता"), true);
  assert.equal(shouldEscalateDharmAfterChat("", ""), false);
});


test("routes common Hinglish live-research and repository operations to Agent", () => {
  for (const message of [
    "Aaj ki taaza news source ke saath batao",
    "Internet pe is claim ko verify karo",
    "Mera GitHub repo check karo aur bugs batao",
    "Mere deployment ko verify karo",
    "Poora system sahi karo aur tests chalao",
  ]) assert.equal(selectDharmTaskMode(message), "agent", message);
});

test("keeps ordinary Hinglish conversation in Chat", () => {
  for (const message of [
    "Aaj ka din kaise hai?",
    "Mujhe ek chhoti kahani sunao",
    "Database kya hota hai?",
    "Python ka matlab samjhao",
  ]) assert.equal(selectDharmTaskMode(message), "chat", message);
});
