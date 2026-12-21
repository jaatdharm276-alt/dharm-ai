"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import MarkdownMessage from "./experience/markdown-message";
import { getDharmAssistantDelta } from "../../lib/dharm-stream-events.mjs";
import "./galaxy-home.css";

const HISTORY_KEY = "dharm-ai:chat-history:v1";

export default function DharmGalaxyHome() {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [agentMode, setAgentMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Ready");
  const [error, setError] = useState("");
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const [historyReady, setHistoryReady] = useState(false);
  const recognitionRef = useRef(null);
  const readerRef = useRef(null);
  const messagePaneRef = useRef(null);
  const stickToBottom = useRef(true);
  const textareaRef = useRef(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
      if (Array.isArray(saved)) setMessages(saved.filter(m => m && ["user", "assistant"].includes(m.role) && typeof m.content === "string").slice(-60));
    } catch {}
    setHistoryReady(true);
  }, []);

  useEffect(() => {
    if (!historyReady) return;
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(messages.slice(-60))); } catch {}
  }, [messages, historyReady]);

  useEffect(() => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    setVoiceSupported(Boolean(SR));
    if (!SR) return;
    const recognition = new SR();
    recognition.lang = navigator.language || "hi-IN";
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.onresult = event => {
      const transcript = Array.from(event.results || []).filter(x => x.isFinal).map(x => x[0]?.transcript || "").join("");
      if (transcript) setInput(v => v ? v + " " + transcript : transcript);
    };
    recognition.onerror = event => {
      setListening(false);
      if (!["aborted", "no-speech"].includes(event.error)) setError("Voice input अभी उपलब्ध नहीं है। आप typing जारी रख सकते हैं।");
    };
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    return () => { recognition.onresult = null; recognition.onerror = null; recognition.onend = null; recognition.abort(); };
  }, []);

  useEffect(() => {
    const pane = messagePaneRef.current;
    if (!pane) return;
    const onScroll = () => { stickToBottom.current = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 90; };
    pane.addEventListener("scroll", onScroll, { passive: true });
    return () => pane.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const pane = messagePaneRef.current;
    if (pane && stickToBottom.current) pane.scrollTop = pane.scrollHeight;
  }, [messages]);

  const sendMessage = useCallback(async (raw = input, forcedAgent = agentMode) => {
    const message = String(raw || "").trim();
    if (!message || busy) return;
    const prior = messages.slice(-20).map(({ role, content }) => ({ role, content }));
    setInput("");
    setError("");
    setBusy(true);
    setStatus(forcedAgent ? "Agent is working" : "Thinking");
    setMessages(old => [...old, { role: "user", content: message }, { role: "assistant", content: "" }]);
    try {
      const response = await fetch(forcedAgent ? "/api/dharm/agent" : "/api/dharm/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: JSON.stringify({ message, messages: prior, taskMode: forcedAgent ? "agent" : "chat" }),
        cache: "no-store",
      });
      if (!response.ok) {
        await response.json().catch(() => ({}));
        throw new Error("अभी जवाब प्राप्त नहीं हो पाया। कृपया थोड़ी देर बाद दोबारा प्रयास करें।");
      }
      if (!response.body) throw new Error("Streaming response उपलब्ध नहीं है।");
      const reader = response.body.getReader();
      readerRef.current = reader;
      const decoder = new TextDecoder();
      let buffer = "";
      let full = "";
      const append = delta => {
        full += delta;
        setMessages(old => old.map((m, i) => i === old.length - 1 ? { ...m, content: m.content + delta } : m));
      };
      const parseFrames = chunk => {
        buffer += chunk;
        const frames = buffer.split("\n\n");
        buffer = frames.pop() || "";
        for (const frame of frames) {
          const line = frame.split("\n").find(x => x.startsWith("data:"));
          if (!line) continue;
          const data = line.slice(5).trim();
          if (!data || data === "[DONE]") continue;
          try {
            const delta = getDharmAssistantDelta(JSON.parse(data));
            if (delta) append(delta);
          } catch {}
        }
      };
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        parseFrames(decoder.decode(value, { stream: true }));
      }
      parseFrames(decoder.decode() + "\n\n");
      if (!full.trim()) {
        append("इस बार उपयोगी जवाब प्राप्त नहीं हुआ। कृपया दोबारा प्रयास करें।");
      }
      if (speakReplies && full && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(full.slice(0, 3500));
        utterance.lang = navigator.language || "hi-IN";
        window.speechSynthesis.speak(utterance);
      }
      setStatus("Ready");
    } catch (cause) {
      setError(cause?.message || "Request पूरा नहीं हो पाया। कृपया दोबारा प्रयास करें।");
      setMessages(old => old.map((m, i) => i === old.length - 1 && !m.content ? { ...m, content: "माफ़ कीजिए, अभी जवाब प्राप्त नहीं हो पाया। कृपया थोड़ी देर बाद दोबारा प्रयास करें।" } : m));
      setStatus("Connection issue");
    } finally {
      setBusy(false);
      readerRef.current = null;
      textareaRef.current?.focus();
    }
  }, [input, agentMode, busy, messages, speakReplies]);

  function toggleMic() {
    if (!recognitionRef.current) {
      setError("इस browser में voice input उपलब्ध नहीं है। आप typing कर सकते हैं।");
      return;
    }
    if (listening) recognitionRef.current.stop();
    else {
      setError("");
      try { recognitionRef.current.start(); setListening(true); }
      catch { setError("Microphone शुरू नहीं हो पाया। कृपया permission जाँचें।"); }
    }
  }

  function startNewChat() {
    if (busy) readerRef.current?.cancel?.().catch?.(() => {});
    setMessages([]);
    setInput("");
    setError("");
    setBusy(false);
    setStatus("Ready");
    stickToBottom.current = true;
  }

  return (
    <main className="dharm-chat-app">
      <header className="dc-header">
        <a className="dc-brand" href="/dharm/" aria-label="DHARM AI home">
          <span className="dc-brand-mark">D</span>
          <span>DHARM AI</span>
        </a>
        <div className="dc-header-actions">
          <span className="dc-status" aria-live="polite">{busy ? status : "Online"}</span>
          <button type="button" className="dc-new-chat" onClick={startNewChat}>＋ <span>New chat</span></button>
        </div>
      </header>

      <section className={"dc-main " + (messages.length ? "has-messages" : "is-empty")}>
        <div className="dc-messages" ref={messagePaneRef} aria-live="polite">
          {messages.length === 0 ? (
            <div className="dc-welcome">
              <div className="dc-welcome-mark">D</div>
              <h1>नमस्ते! मैं DHARM AI हूँ।</h1>
              <p>आज मैं आपकी किस तरह मदद कर सकता हूँ?</p>
            </div>
          ) : messages.map((m, i) => (
            <article key={i} className={"dc-message " + m.role}>
              {m.role === "assistant" && <div className="dc-assistant-label"><span className="dc-mini-mark">D</span><b>DHARM AI</b></div>}
              {m.role === "user" ? <div className="dc-user-content">{m.content}</div> : (
                <div className="dc-assistant-content">
                  {m.content ? <MarkdownMessage content={m.content} /> : <span className="dc-thinking">सोच रहा हूँ…</span>}
                </div>
              )}
            </article>
          ))}
        </div>

        <div className="dc-compose-area">
          {error && <p className="dc-error" role="alert">{error}</p>}
          <form className="dc-composer" onSubmit={e => { e.preventDefault(); sendMessage(); }}>
            <textarea
              ref={textareaRef}
              value={input}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); } }}
              placeholder="DHARM AI से कुछ भी पूछें"
              aria-label="Message DHARM AI"
              rows={1}
              maxLength={12000}
              disabled={busy}
            />
            <button type="button" className={"dc-icon-button dc-mic " + (listening ? "listening" : "")} onClick={toggleMic} aria-label="Voice input" disabled={!voiceSupported || busy}>🎙</button>
            <button type="submit" className="dc-send" disabled={busy || !input.trim()} aria-label="Send message">{busy ? "…" : "↑"}</button>
          </form>
          <div className="dc-composer-footer">
            <div className="dc-mode-switch" role="group" aria-label="Response mode">
              <button type="button" className={!agentMode ? "active" : ""} onClick={() => setAgentMode(false)}>Chat</button>
              <button type="button" className={agentMode ? "active" : ""} onClick={() => setAgentMode(true)}>Agent</button>
            </div>
            <label className="dc-read-aloud"><input type="checkbox" checked={speakReplies} onChange={e => setSpeakReplies(e.target.checked)} /> Read replies aloud</label>
            <span className="dc-hint">Enter to send · Shift + Enter for new line</span>
          </div>
        </div>
      </section>
      <footer className="dc-footer">Powered by Dharm AI</footer>
    </main>
  );
}
