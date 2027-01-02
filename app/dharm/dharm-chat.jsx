"use client";

import { createElement, useEffect, useRef, useState } from "react";
import { createDharmVoiceInputAdapter } from "../../lib/dharm-voice-input.mjs";
import { createDharmVoiceOutputAdapter } from "../../lib/dharm-voice-output.mjs";
import { routeDharmVoiceCommand } from "../../lib/dharm-voice-command.mjs";


function renderInlineMarkdown(text, keyPrefix = "inline") {
  const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g;
  const parts = String(text).split(pattern);
  return parts.map((part, index) => {
    const key = `${keyPrefix}-${index}`;
    if (part.startsWith("**") && part.endsWith("**")) {
      return createElement("strong", { key }, part.slice(2, -2));
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return createElement("code", { key, className: "dharm-inline-code" }, part.slice(1, -1));
    }
    if (part.startsWith("*") && part.endsWith("*")) {
      return createElement("em", { key }, part.slice(1, -1));
    }
    return part;
  });
}

function renderMarkdown(source) {
  const normalized = String(source || "")
    .replace(/\r\n?/g, "\n")
    .replace(/<br\s*\/?\s*>/gi, "\n");
  const lines = normalized.split("\n");
  const blocks = [];
  let paragraph = [];
  let list = [];
  let listType = "";
  let code = [];
  let inCode = false;

  const flushParagraph = () => {
    if (paragraph.length) {
      const key = `p-${blocks.length}`;
      blocks.push(createElement("p", { key }, renderInlineMarkdown(paragraph.join(" "), key)));
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list.length) {
      const Tag = listType === "ol" ? "ol" : "ul";
      const key = `list-${blocks.length}`;
      blocks.push(createElement(Tag, { key }, list.map((item, index) =>
        createElement("li", { key: index }, renderInlineMarkdown(item, `${key}-${index}`))
      )));
      list = [];
      listType = "";
    }
  };
  const cells = (line) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());
  const isTableDivider = (line) => /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();

    if (trimmed.startsWith("```")) {
      flushParagraph(); flushList();
      if (inCode) {
        blocks.push(createElement("pre", { key: `code-${blocks.length}` },
          createElement("code", null, code.join("\n"))
        ));
        code = [];
      }
      inCode = !inCode;
      continue;
    }
    if (inCode) { code.push(line); continue; }

    if (trimmed.includes("|") && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
      flushParagraph(); flushList();
      const header = cells(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim().includes("|") && lines[i].trim()) {
        rows.push(cells(lines[i]));
        i += 1;
      }
      i -= 1;
      const key = `table-${blocks.length}`;
      blocks.push(createElement("div", { key, className: "dharm-table-wrap" },
        createElement("table", { className: "dharm-table" },
          createElement("thead", null, createElement("tr", null, header.map((cell, index) =>
            createElement("th", { key: index }, renderInlineMarkdown(cell))
          ))),
          createElement("tbody", null, rows.map((row, rowIndex) =>
            createElement("tr", { key: rowIndex }, header.map((_, colIndex) =>
              createElement("td", { key: colIndex }, renderInlineMarkdown(row[colIndex] || ""))
            ))
          ))
        )
      ));
      continue;
    }

    const heading = trimmed.match(/^(#{1,3})\s+(.+)$/);
    const bullet = line.match(/^\s*[-*+]\s+(.+)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.+)$/);
    if (heading) {
      flushParagraph(); flushList();
      const Tag = `h${heading[1].length}`;
      blocks.push(createElement(Tag, { key: `h-${blocks.length}` }, renderInlineMarkdown(heading[2])));
    } else if (bullet || numbered) {
      flushParagraph();
      const nextType = numbered ? "ol" : "ul";
      if (list.length && listType !== nextType) flushList();
      listType = nextType;
      list.push((bullet || numbered)[1]);
    } else if (trimmed === ":" && list.length) {
      list[list.length - 1] = `${list[list.length - 1]}:`;
    } else if (!trimmed) {
      flushParagraph(); flushList();
    } else {
      flushList();
      paragraph.push(trimmed);
    }
  }
  flushParagraph(); flushList();
  if (inCode && code.length) {
    blocks.push(createElement("pre", { key: `code-${blocks.length}` },
      createElement("code", null, code.join("\n"))
    ));
  }
  return blocks;
}

const DHARM_HISTORY_KEY = "dharm-ai:chat-history:v1";
const MAX_STORED_MESSAGES = 60;

const STARTER_PROMPTS = [
  "Explain a difficult topic simply",
  "Help me plan a project",
  "Review and debug my code",
  "Research a topic and separate facts from assumptions",
];

function readSseData(buffer, onText, onStatus = () => {}, onTask = () => {}) {
  const frames = buffer.split("\n\n");
  const remainder = frames.pop() || "";
  for (const frame of frames) {
    const line = frame.split("\n").find((item) => item.startsWith("data:"));
    if (!line) continue;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") continue;
    try {
      const parsed = JSON.parse(data);
      const delta = parsed?.choices?.[0]?.delta?.content;
      if (typeof delta === "string" && delta) onText(delta);
      if (parsed?.orion_status && typeof parsed.orion_status.detail === "string") onStatus(parsed.orion_status);
      if (parsed?.dharm_task && typeof parsed.dharm_task.runId === "string") onTask(parsed.dharm_task);
    } catch {
      // Ignore malformed provider frames; the stream remains open.
    }
  }
  return remainder;
}

export default function DharmChat() {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [agentMode, setAgentMode] = useState(false);
  const [capabilities, setCapabilities] = useState(null);
  const [error, setError] = useState("");
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [voiceListening, setVoiceListening] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState("idle");
  const [voiceOutputStatus, setVoiceOutputStatus] = useState("idle");
  const [voiceOutputSupported, setVoiceOutputSupported] = useState(false);
  const [voiceDraft, setVoiceDraft] = useState(false);
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [agentStatus, setAgentStatus] = useState("");
  const [retryableRunId, setRetryableRunId] = useState("");
  const [retryableMessage, setRetryableMessage] = useState("");
  const abortRef = useRef(null);
  const bottomRef = useRef(null);
  const voiceInputAdapterRef = useRef(null);
  const voiceOutputAdapterRef = useRef(null);
  const activeRunIdRef = useRef(null);
  const activeRunDurableRef = useRef(false);
  const shouldAutoScrollRef = useRef(true);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(DHARM_HISTORY_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) {
        const safeMessages = parsed
          .filter((item) => item && (item.role === "user" || item.role === "assistant") && typeof item.content === "string")
          .slice(-MAX_STORED_MESSAGES)
          .map((item) => ({ role: item.role, content: item.content.slice(0, 12_000) }));
        setMessages(safeMessages);
      }
    } catch {
      // Local history is best-effort; chat remains usable when storage is unavailable.
    }
    setHistoryLoaded(true);
  }, []);

  useEffect(() => {
    if (!historyLoaded) return;
    try {
      const safeMessages = messages
        .filter((item) => item && (item.role === "user" || item.role === "assistant") && typeof item.content === "string")
        .slice(-MAX_STORED_MESSAGES)
        .map((item) => ({ role: item.role, content: item.content.slice(0, 12_000) }));
      window.localStorage.setItem(DHARM_HISTORY_KEY, JSON.stringify(safeMessages));
    } catch {
      // Storage quota/private browsing must not block chat.
    }
  }, [messages, historyLoaded]);

  useEffect(() => {
    const outputAdapter = createDharmVoiceOutputAdapter({
      environment: window,
      onState: setVoiceOutputStatus,
      onError: () => setError("Device voice playback failed. Please try again or read the response on screen."),
    });
    setVoiceOutputSupported(outputAdapter.supported);
    voiceOutputAdapterRef.current = outputAdapter;
    return () => {
      outputAdapter.destroy();
      voiceOutputAdapterRef.current = null;
    };
  }, []);

  useEffect(() => {
    const adapter = createDharmVoiceInputAdapter({
      environment: window,
      language: navigator.language || "hi-IN",
      onTranscript: (transcript) => {
        setVoiceDraft(true);
        setVoiceStatus("transcribing");
        setInput((current) => {
        const prefix = current.trim();
        return prefix ? prefix + " " + transcript : transcript;
        });
      },
      onState: (state) => { setVoiceListening(state === "listening"); setVoiceStatus(state); },
      onError: (code) => {
        setVoiceStatus(code === "aborted" ? "cancelled" : code === "no-speech" ? "idle" : "error");
        if (code !== "aborted" && code !== "no-speech") {
          setError("Voice input failed: " + code + ". You can type your message instead.");
        }
      },
    });
    setVoiceSupported(adapter.supported);
    voiceInputAdapterRef.current = adapter;
    return () => {
      adapter.destroy();
      voiceInputAdapterRef.current = null;
    };
  }, []);

  useEffect(() => {
    const updateScrollIntent = () => {
      const remaining = document.documentElement.scrollHeight - window.scrollY - window.innerHeight;
      shouldAutoScrollRef.current = remaining < 180;
    };
    window.addEventListener("scroll", updateScrollIntent, { passive: true });
    return () => window.removeEventListener("scroll", updateScrollIntent);
  }, []);

  useEffect(() => {
    let active = true;
    fetch("/api/dharm/capabilities", { cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((payload) => { if (active) setCapabilities(payload?.capabilities || null); })
      .catch(() => { if (active) setCapabilities(null); });
    return () => { active = false; };
  }, []);

  async function sendMessage(value = input, options = {}) {
    const message = typeof value === "string" ? value.trim() : "";
    if (!message || busy) return;
    const retryOfRunId = typeof options.retryOfRunId === "string" ? options.retryOfRunId : null;
    if (voiceOutputStatus === "speaking") voiceOutputAdapterRef.current?.stop();
    const voiceRoute = !retryOfRunId && voiceDraft ? routeDharmVoiceCommand(message) : null;
    if (voiceRoute?.route === "clarify") {
      setError("Voice command स्पष्ट नहीं है। Transcript को edit करें या अपना सवाल टाइप करें।");
      return;
    }
    if (voiceRoute?.route === "confirmation") {
      setError("यह sensitive command voice से execute नहीं होगी। कृपया action को visual interface में review और confirm करें।");
      return;
    }
    if (voiceRoute?.route === "workspace") {
      window.location.href = "/dharm/workspace";
      return;
    }
    const useAgentMode = Boolean(retryOfRunId) || agentMode || voiceRoute?.route === "agent";
    if (useAgentMode && !agentMode) setAgentMode(true);
    setVoiceDraft(false);
    setRetryableRunId("");
    setRetryableMessage(message);
    activeRunIdRef.current = null;
    activeRunDurableRef.current = false;
    const history = messages.slice(-20).map(({ role, content }) => ({ role, content }));
    setMessages((current) => [...current, { role: "user", content: message }, { role: "assistant", content: "" }]);
    setInput("");
    setError("");
    setAgentStatus(useAgentMode ? "Agent शुरू हो रहा है…" : "");
    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const requestBody = { message, messages: history, taskMode: useAgentMode ? "agent" : "chat" };
      if (retryOfRunId) requestBody.retryOfRunId = retryOfRunId;
      const endpoint = retryOfRunId
        ? "/api/v1/agents/runs/" + encodeURIComponent(retryOfRunId) + "/retry"
        : useAgentMode ? "/api/dharm/agent" : "/api/dharm/chat";
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
        cache: "no-store",
      });
      const durableRunId = response.headers.get("x-dharm-agent-run-id");
      if (durableRunId && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(durableRunId)) {
        activeRunIdRef.current = durableRunId;
        activeRunDurableRef.current = true;
      }
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        const requestError = new Error(payload.error || "DHARM AI could not accept this request. Please try again.");
        requestError.status = response.status;
        throw requestError;
      }
      if (!response.body) throw new Error("The chat stream is unavailable. Please retry.");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      const appendDelta = (delta) => {
        setMessages((current) => {
          const next = [...current];
          const last = next[next.length - 1];
          if (last?.role === "assistant") next[next.length - 1] = { ...last, content: last.content + delta };
          return next;
        });
      };
      const updateStatus = (status) => setAgentStatus(status.detail);
      const updateTask = (event) => {
        if (event.durable !== true || typeof event.runId !== "string") return;
        activeRunIdRef.current = event.runId;
        activeRunDurableRef.current = true;
        if (event.state === "failed" || event.state === "cancelled") {
          setRetryableRunId(event.runId);
          setRetryableMessage(message);
        } else if (event.state === "completed") {
          setRetryableRunId("");
          setRetryableMessage("");
        }
      };
      while (true) {
        const { value: chunk, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(chunk, { stream: true });
        buffer = readSseData(buffer, appendDelta, updateStatus, updateTask);
      }
      buffer += decoder.decode();
      readSseData(buffer + "\n\n", appendDelta, updateStatus, updateTask);
    } catch (cause) {
      if (cause?.name === "AbortError") {
        if (activeRunIdRef.current && activeRunDurableRef.current) {
          setRetryableRunId(activeRunIdRef.current);
          setRetryableMessage(message);
        }
      } else {
        if (cause?.status === 409) {
          setRetryableRunId("");
          setRetryableMessage("");
        } else if (activeRunIdRef.current && activeRunDurableRef.current) {
          setRetryableRunId(activeRunIdRef.current);
          setRetryableMessage(message);
        } else if (retryOfRunId) {
          setRetryableRunId(retryOfRunId);
          setRetryableMessage(message);
        }
        setError(cause?.message || "Something went wrong. Please try again.");
        setMessages((current) => current.map((item, index) =>
          index === current.length - 1 && item.role === "assistant" && !item.content
            ? { ...item, content: "I could not complete that response. Please try again." }
            : item
        ));
      }
    } finally {
      setBusy(false);
      setAgentStatus("");
      abortRef.current = null;
      activeRunIdRef.current = null;
      activeRunDurableRef.current = false;
      if (shouldAutoScrollRef.current) bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }
  async function stopCurrentTask() {
    const runId = activeRunIdRef.current;
    const isDurable = activeRunDurableRef.current;
    if (isDurable && runId) {
      try {
        const response = await fetch("/api/dharm/agent/runs/" + encodeURIComponent(runId) + "/cancel", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: "user_stop" }),
          cache: "no-store",
          keepalive: true,
        });
        if (response.ok) {
          setRetryableRunId(runId);
          setRetryableMessage(current => current || input.trim());
          setAgentStatus("काम रोक दिया गया — task status सुरक्षित है");
        } else if (response.status === 401) {
          setError("Task रोकने की पुष्टि नहीं हुई: दोबारा sign in करें और task status जाँचें।");
        } else if (response.status !== 409 && response.status !== 404) {
          setError("Task cancellation database में confirm नहीं हो सकी। Status refresh करें।");
        }
      } catch {
        setError("Task cancellation server तक नहीं पहुँच सकी। Status refresh करें।");
      }
    }
    abortRef.current?.abort();
  }

  function toggleVoiceOutput() {
    const adapter = voiceOutputAdapterRef.current;
    if (!adapter?.supported) {
      setError("इस browser में device voice playback उपलब्ध नहीं है।");
      return;
    }
    if (voiceOutputStatus === "speaking") {
      adapter.stop();
      return;
    }
    const latestAssistant = [...messages].reverse().find(item => item.role === "assistant" && typeof item.content === "string" && item.content.trim());
    if (!latestAssistant) return;
    const result = adapter.speak(latestAssistant.content, { language: typeof navigator !== "undefined" ? navigator.language : "hi-IN" });
    if (!result.ok) setError("इस response को voice में पढ़ा नहीं जा सका।");
  }

  function toggleVoiceInput() {
    if (voiceOutputStatus === "speaking") voiceOutputAdapterRef.current?.stop();
    const adapter = voiceInputAdapterRef.current;
    if (!adapter?.supported) {
      setError("Voice input is not supported in this browser. Please type your message.");
      return;
    }
    if (voiceListening) {
      const result = adapter.stop();
      if (!result.ok) { setVoiceListening(false); setVoiceStatus("error"); }
      return;
    }
    setError("");
    const result = adapter.start();
    if (!result.ok && result.reason !== "already_active") {
      setVoiceListening(false);
      setVoiceStatus("error");
      if (result.reason === "unsupported") {
        setError("Voice input is not supported in this browser. Please type your message.");
      }
    }
  }

  function startNewChat() {
    if (voiceOutputStatus === "speaking") voiceOutputAdapterRef.current?.stop();
    if (busy) {
      activeRunIdRef.current = null;
      activeRunDurableRef.current = false;
      abortRef.current?.abort();
    }
    setMessages([]);
    setInput("");
    setVoiceDraft(false);
    setRetryableRunId("");
    setRetryableMessage("");
    setError("");
    setBusy(false);
  }

  const latestAssistantText = [...messages].reverse().find(item => item.role === "assistant" && typeof item.content === "string" && item.content.trim())?.content || "";

  return (
    <main className="dharm-shell">
      <header className="dharm-header">
        <a className="dharm-brand" href="/dharm" aria-label="DHARM AI home">
          <span className="dharm-mark">D</span>
          <span><strong>DHARM AI</strong><small>Independent AI Platform</small></span>
        </a>
        <nav className="dharm-nav" aria-label="Main navigation">
          <button type="button" onClick={() => setAgentMode((value) => !value)} aria-pressed={agentMode}>{agentMode ? "Agent mode: On" : "Agent mode: Off"}</button>
          <a href="/dharm/experience">Galaxy Center</a>
          <button type="button" onClick={() => { window.location.href = "/dharm/workspace"; }}>Workspace</button>
          <button type="button" onClick={startNewChat}>New chat</button>
        </nav>
      </header>

      <section className="dharm-content">
        {messages.length === 0 ? (
          <div className="dharm-welcome">
            <div className="dharm-orbit">✦</div>
            <p className="dharm-eyebrow">POWERED BY DHARM AI</p>
            <h1>What can I help you with?</h1>
            <p className="dharm-subtitle">Ask directly. Explore ideas, solve problems, write code, or plan your next project.</p>
            <p className="dharm-subtitle" aria-live="polite">{agentMode ? "Agent mode uses bounded web research and available tools." : "Chat mode: direct text conversation."}</p>
            {capabilities ? <div className="dharm-capabilities" aria-label="Available capabilities"><span>Web: {capabilities.web_research?.status || "checking"}</span><span>Code: {capabilities.code_workspace?.status || "checking"}</span><span>APIs: {capabilities.external_api_connectors?.status || "checking"}</span></div> : null}
            <div className="dharm-starters">
              {STARTER_PROMPTS.map((prompt) => (
                <button type="button" key={prompt} onClick={() => sendMessage(prompt)}>{prompt}<span>↗</span></button>
              ))}
            </div>
          </div>
        ) : (
          <div className="dharm-thread" aria-live="polite">
            {messages.map((item, index) => (
              <article className={item.role === "user" ? "dharm-message user" : "dharm-message assistant"} key={index}>
                <div className="dharm-avatar">{item.role === "user" ? "You" : "D"}</div>
                <div className="dharm-message-body">
                  <strong>{item.role === "user" ? "You" : "DHARM AI"}</strong>
                  <div className="dharm-markdown">{item.content ? renderMarkdown(item.content) : (busy ? <p>Thinking…</p> : null)}{item.role === "assistant" && busy && agentMode && agentStatus ? <p className="dharm-agent-status" role="status" aria-live="polite">✦ {agentStatus}</p> : null}</div>
                </div>
              </article>
            ))}
            <div ref={bottomRef} />
          </div>
        )}
      </section>

      <footer className="dharm-composer-wrap">
        {error ? <p className="dharm-error" role="alert">{error}</p> : null}
        {retryableRunId && retryableMessage && !busy ? (
          <button
            type="button"
            className="dharm-retry-button"
            onClick={() => sendMessage(retryableMessage, { retryOfRunId: retryableRunId })}
          >↻ Retry Agent task</button>
        ) : null}
        <form className="dharm-composer" onSubmit={(event) => { event.preventDefault(); sendMessage(); }}>
          <textarea
            value={input}
            onChange={(event) => { setVoiceDraft(false); setInput(event.target.value); }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                sendMessage();
              }
            }}
            placeholder="Message DHARM AI…"
            aria-label="Message DHARM AI"
            rows={2}
            maxLength={12000}
            disabled={busy}
          />
          <div className="dharm-composer-bottom">
            <span>Enter to send · Shift + Enter for a new line · History saved on this device</span>
            <span className="dharm-voice-state" aria-live="polite">{voiceStatus === "listening" ? "Listening…" : voiceStatus === "transcribing" ? "Transcribing…" : voiceStatus === "cancelled" ? "Voice input cancelled" : voiceStatus === "error" ? "Voice input error" : voiceOutputStatus === "speaking" ? "Speaking…" : voiceOutputStatus === "cancelled" ? "Speech playback stopped" : voiceOutputStatus === "error" ? "Voice playback error" : ""}</span>
            <div className="dharm-composer-actions">
              <button type="button" className="dharm-tts-button" onClick={toggleVoiceOutput} disabled={!voiceOutputSupported || !latestAssistantText || busy} aria-label={voiceOutputStatus === "speaking" ? "Stop speech playback" : "Read latest answer aloud"} title={voiceOutputSupported ? "Read latest answer aloud" : "Device voice playback is unavailable"}>{voiceOutputStatus === "speaking" ? "■" : "🔊"}</button>
              <button type="button" className="dharm-mic-button" onClick={toggleVoiceInput} disabled={!voiceSupported || busy} aria-label={voiceListening ? "Stop voice input" : "Start voice input"} aria-pressed={voiceListening} title={voiceSupported ? (voiceListening ? "Stop voice input" : "Speak your message") : "Voice input is not supported in this browser"}>{voiceListening ? "■" : "🎙️"}</button>
              {busy ? <button type="button" className="dharm-stop-button" onClick={stopCurrentTask} aria-label="Stop current task" title="Stop current task">■</button> : <button type="submit" disabled={!input.trim()} aria-label="Send message">↑</button>}
            </div>
          </div>
        </form>
        <p className="dharm-credit">Created by Dharmraj Jat</p>
      </footer>

      <style jsx global>{`
        :root { color-scheme: light; }
        .dharm-shell { min-height: 100vh; display:flex; flex-direction:column; background:#fff; color:#18221f; font-family:Arial,Helvetica,sans-serif; }
        .dharm-header { height:76px; padding:0 clamp(18px,5vw,72px); display:flex; align-items:center; justify-content:space-between; border-bottom:1px solid #edf1ef; }
        .dharm-brand { display:flex; align-items:center; gap:11px; color:inherit; text-decoration:none; }
        .dharm-mark { width:42px; height:42px; display:grid; place-items:center; border-radius:14px; color:white; font-size:23px; font-weight:800; background:linear-gradient(145deg,#1a8064,#124b3e); box-shadow:0 5px 18px #176b542b; }
        .dharm-brand strong,.dharm-brand small { display:block; }
        .dharm-brand strong { font-size:16px; letter-spacing:1.4px; }
        .dharm-brand small { margin-top:4px; color:#75817c; font-size:11px; }
        .dharm-nav { display:flex; align-items:center; gap:20px; }
        .dharm-nav a { color:#52615b; text-decoration:none; font-size:13px; }
        .dharm-nav button { border:1px solid #dce5e0; background:white; border-radius:999px; padding:10px 15px; color:#23463a; font-weight:600; }
        .dharm-content { width:min(850px,100%); margin:0 auto; padding:32px 22px 180px; flex:1; }
        .dharm-welcome { min-height:58vh; display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; }
        .dharm-orbit { width:58px; height:58px; border-radius:20px; display:grid; place-items:center; background:#eaf5f0; color:#167456; font-size:30px; margin-bottom:22px; }
        .dharm-eyebrow { font-size:10px; letter-spacing:2.5px; font-weight:800; color:#16805d; }
        .dharm-welcome h1 { margin:8px 0 10px; font-size:clamp(30px,5vw,46px); letter-spacing:-1.8px; }
        .dharm-subtitle { max-width:530px; color:#728078; line-height:1.7; font-size:15px; }
        .dharm-capabilities { display:flex; flex-wrap:wrap; justify-content:center; gap:8px; margin-top:18px; color:#64736b; font-size:11px; } .dharm-capabilities span { border:1px solid #e5ece8; border-radius:999px; padding:6px 10px; background:#fbfdfc; }
        .dharm-starters { width:min(620px,100%); display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; margin-top:28px; }
        .dharm-starters button { display:flex; align-items:center; justify-content:space-between; gap:12px; text-align:left; min-height:58px; border:1px solid #e5ece8; background:#fff; border-radius:15px; padding:13px 15px; color:#3d5148; font-size:13px; cursor:pointer; }
        .dharm-starters button:hover { border-color:#9fc9b7; background:#f8fcfa; }
        .dharm-thread { padding:20px 0 28px; }
        .dharm-message { display:flex; gap:15px; padding:22px 0; border-bottom:1px solid #f0f3f1; }
        .dharm-avatar { flex:0 0 34px; height:34px; display:grid; place-items:center; border-radius:12px; background:#eaf5f0; color:#176b54; font-size:11px; font-weight:800; }
        .dharm-message.user .dharm-avatar { background:#f0f2f1; color:#59645e; }
        .dharm-message-body { min-width:0; flex:1; }
        .dharm-message-body strong { display:block; font-size:13px; margin:2px 0 9px; }
        .dharm-markdown { min-width:0; color:#34423b; line-height:1.75; font-size:15px; overflow-wrap:anywhere; }
        .dharm-markdown p { white-space:pre-wrap; margin:0 0 12px; }
        .dharm-markdown p:last-child { margin-bottom:0; }
        .dharm-agent-status { color:#688276; font-size:12px; margin-top:10px !important; }
        .dharm-markdown strong { color:#1e3028; font-weight:700; }
        .dharm-markdown h1,.dharm-markdown h2,.dharm-markdown h3 { color:#1e3028; line-height:1.35; margin:18px 0 9px; }
        .dharm-markdown h1 { font-size:22px; } .dharm-markdown h2 { font-size:19px; } .dharm-markdown h3 { font-size:16px; }
        .dharm-markdown ul,.dharm-markdown ol { margin:8px 0 14px; padding-left:24px; }
        .dharm-markdown li { margin:5px 0; padding-left:3px; }
        .dharm-markdown pre { overflow-x:auto; padding:13px; border-radius:12px; background:#f4f7f5; color:#23352c; font-size:13px; line-height:1.6; }
        .dharm-markdown .dharm-inline-code { padding:2px 5px; border-radius:5px; background:#eef3f0; font-size:.9em; }
        .dharm-content,.dharm-thread,.dharm-message,.dharm-message-body { min-width:0; max-width:100%; }
        .dharm-table-wrap { display:block; width:100%; max-width:100%; min-width:0; overflow-x:auto; overscroll-behavior-x:contain; -webkit-overflow-scrolling:touch; margin:12px 0 18px; border:1px solid #e5ece8; border-radius:10px; }
        .dharm-table { width:max-content; min-width:100%; border-collapse:collapse; font-size:13px; line-height:1.5; }
        .dharm-markdown pre { max-width:100%; overflow-x:auto; }
        .dharm-shell { width:100%; max-width:100vw; overflow-x:hidden; }
        .dharm-table th,.dharm-table td { padding:10px 12px; border-bottom:1px solid #e9efeb; text-align:left; vertical-align:top; }
        .dharm-table th { background:#f4f8f6; color:#233d32; font-weight:700; }
        .dharm-table tr:last-child td { border-bottom:0; }
        .dharm-composer-wrap { position:sticky; bottom:0; z-index:5; width:min(850px,100%); margin:0 auto; padding:14px 22px 18px; background:linear-gradient(180deg,#ffffff00,#fff 18%); }
        .dharm-tts-button { border:1px solid #d8e6de; border-radius:999px; min-width:40px; height:40px; background:#f7fbf8; color:#176b54; font-size:15px; cursor:pointer; }
        .dharm-tts-button:disabled { opacity:.4; cursor:not-allowed; }
        .dharm-stop-button { border:1px solid #f1c8c8; border-radius:999px; min-width:40px; height:40px; background:#fff7f7; color:#a33b3b; font-size:14px; cursor:pointer; }
        .dharm-retry-button { margin:0 0 10px auto; display:block; border:1px solid #cfe0d6; border-radius:999px; padding:8px 13px; background:#f5faf7; color:#176b54; font-size:12px; font-weight:700; cursor:pointer; }
        .dharm-composer { border:1px solid #dfe8e3; border-radius:20px; padding:13px 14px 10px; box-shadow:0 8px 35px #203b2b0c; background:#fff; }
        .dharm-composer textarea { display:block; width:100%; resize:vertical; border:0; outline:0; font:inherit; font-size:15px; line-height:1.6; color:#1c2a23; min-height:50px; max-height:180px; background:transparent; }
        .dharm-composer textarea::placeholder { color:#9aa69f; }
        .dharm-composer-bottom { display:flex; align-items:center; justify-content:space-between; gap:12px; color:#9aa69f; font-size:11px; }
        .dharm-composer-bottom button { width:38px; height:38px; border:0; border-radius:13px; background:#176b54; color:white; font-size:24px; cursor:pointer; }
        .dharm-composer-bottom button:disabled { opacity:.4; cursor:not-allowed; }
        .dharm-voice-state { color:#64736b; font-size:12px; }
        .dharm-composer-actions { display:flex; align-items:center; gap:8px; flex:0 0 auto; }
        .dharm-composer-actions .dharm-mic-button { width:38px; height:38px; border:1px solid #dce8e1; border-radius:13px; background:#f5faf7; color:#176b54; font-size:17px; cursor:pointer; }
        .dharm-composer-actions .dharm-mic-button[aria-pressed="true"] { background:#fff0ef; color:#b42318; border-color:#f3c4bf; }
        .dharm-composer-actions .dharm-mic-button:disabled { opacity:.45; cursor:not-allowed; }

        .dharm-disclaimer,.dharm-credit { text-align:center; color:#98a39d; font-size:10px; margin:9px 0 0; }
        .dharm-credit { letter-spacing:.5px; color:#718078; }
        .dharm-error { color:#b42318; font-size:12px; text-align:center; }
        @media(max-width:560px) { .dharm-header { min-height:66px; height:auto; padding-block:10px; gap:8px; flex-wrap:wrap; } .dharm-brand small { display:none; } .dharm-nav { gap:6px; flex-wrap:wrap; } .dharm-nav button { padding:8px 10px; font-size:11px; } .dharm-starters { grid-template-columns:1fr; } .dharm-content { padding-inline:16px; } .dharm-composer-wrap { padding-inline:14px; } .dharm-welcome { min-height:52vh; } }
      `}</style>
    </main>
  );
}
