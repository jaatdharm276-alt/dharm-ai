"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import "./experience.css";
import UniverseWorld from "./universe-world";

const LEFT_FEATURES = [
  { id: "agent", icon: "🧠", title: "AGI Agent", detail: "Plan · Reason · Act", action: "agent" },
  { id: "news", icon: "🌐", title: "Real-time News", detail: "India & Global · source checked", prompt: "Aaj ki India aur world ki latest news reliable sources aur publication time ke saath batao." },
  { id: "builder", icon: "⌘", title: "Project Builder", detail: "Code · App · AI", href: "/dharm/workspace" },
  { id: "workspace", icon: "▱", title: "Workspace", detail: "Files · Docs · Run", href: "/dharm/workspace" },
  { id: "memory", icon: "◉", title: "Memory", detail: "Conversation context", action: "memory" },
];
const RIGHT_FEATURES = [
  { id: "galaxy", icon: "🪐", title: "Galaxy Center", detail: "Explore · Rotate · Learn", action: "galaxy" },
  { id: "hologram", icon: "◇", title: "Holographic UI", detail: "3D · Immersive · Future", action: "hologram" },
  { id: "research", icon: "⌕", title: "Web Research", detail: "Read-only · cited sources", prompt: "Is topic par web research karo, reliable sources kholo, facts aur assumptions alag rakho: " },
  { id: "browser", icon: "▣", title: "Cloud Browser", detail: "Not enabled · security pending", disabled: true },
  { id: "multiagent", icon: "⬡", title: "Multi-Tool Agent", detail: "Use · Combine · Verify", action: "agent" },
];

function FeatureCard({ item, onAction }) {
  const content = <><span className="poster-feature-icon" aria-hidden="true">{item.icon}</span><strong>{item.title}</strong><small>{item.detail}</small>{item.disabled ? <em>NOT ENABLED</em> : <em>OPEN ↗</em>}</>;
  if (item.href) return <a className="poster-feature" href={item.href}>{content}</a>;
  return <button className="poster-feature" type="button" disabled={item.disabled} onClick={() => onAction(item)}>{content}</button>;
}

export default function DharmExperience() {
  const [mode, setMode] = useState("chat");
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState([]);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceAvailable, setVoiceAvailable] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const [status, setStatus] = useState("CONNECTING");
  const [capabilities, setCapabilities] = useState(null);
  const [error, setError] = useState("");
  const recognitionRef = useRef(null);
  const chatEndRef = useRef(null);
  const messagesRef = useRef(null);
  const abortRef = useRef(null);
  const shouldAutoScroll = useRef(true);

  useEffect(() => {
    let active = true;
    fetch("/api/dharm/capabilities", { cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((payload) => {
        if (!active) return;
        setCapabilities(payload?.capabilities || null);
        setStatus(payload?.capabilities?.text_chat?.status === "configured" ? "AI CORE CONNECTED" : "AI CORE NEEDS CONFIGURATION");
      })
      .catch(() => { if (active) setStatus("CAPABILITY STATUS UNAVAILABLE"); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem("dharm-ai:chat-history:v1") || "[]");
      if (Array.isArray(saved)) setMessages(saved.filter((m) => m && ["user", "assistant"].includes(m.role) && typeof m.content === "string").slice(-40));
    } catch {
      // Invalid or unavailable browser storage must not prevent the chat from loading.
    } finally {
      setHistoryLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!historyLoaded) return;
    try { window.localStorage.setItem("dharm-ai:chat-history:v1", JSON.stringify(messages.slice(-40))); } catch {}
  }, [messages, historyLoaded]);

  useEffect(() => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    setVoiceAvailable(Boolean(SR));
    if (!SR) return undefined;
    const recognition = new SR();
    recognition.lang = navigator.language || "hi-IN";
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      const text = Array.from(event.results || []).filter((result) => result.isFinal).map((result) => result[0]?.transcript || "").join("");
      if (text) setInput((current) => current.trim() ? current + " " + text : text);
    };
    recognition.onerror = (event) => {
      setListening(false);
      if (event.error !== "no-speech" && event.error !== "aborted") setError("Voice input: " + event.error);
    };
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    return () => { recognition.onresult = null; recognition.onerror = null; recognition.onend = null; recognition.abort(); };
  }, []);

  useEffect(() => {
    const container = messagesRef.current;
    if (!container) return undefined;
    const onScroll = () => {
      const remaining = container.scrollHeight - container.scrollTop - container.clientHeight;
      shouldAutoScroll.current = remaining < 48;
    };
    container.addEventListener("scroll", onScroll, { passive: true });
    return () => container.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (shouldAutoScroll.current) chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  const send = useCallback(async (text = input, requestedMode = mode) => {
    const prompt = String(text || "").trim();
    if (!prompt || busy) return;
    const history = messages.slice(-16).map(({ role, content }) => ({ role, content }));
    setMessages((old) => [...old, { role: "user", content: prompt }, { role: "assistant", content: "" }]);
    setInput("");
    setError("");
    setBusy(true);
    setStatus(requestedMode === "agent" ? "AGENT EXECUTING" : "AI THINKING");
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const response = await fetch(requestedMode === "agent" ? "/api/dharm/agent" : "/api/dharm/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: JSON.stringify({ message: prompt, messages: history, taskMode: requestedMode === "agent" ? "agent" : "chat" }),
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || "DHARM AI request failed (" + response.status + ").");
      }
      if (!response.body) throw new Error("Streaming response is unavailable.");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let full = "";
      const consume = (chunk) => {
        buffer += chunk;
        const frames = buffer.split("\n\n");
        buffer = frames.pop() || "";
        for (const frame of frames) {
          const line = frame.split("\n").find((entry) => entry.startsWith("data:"));
          if (!line) continue;
          const raw = line.slice(5).trim();
          if (!raw || raw === "[DONE]") continue;
          try {
            const event = JSON.parse(raw);
            const delta = event?.choices?.[0]?.delta?.content;
            if (typeof delta === "string" && delta) {
              full += delta;
              setMessages((old) => old.map((item, index) => index === old.length - 1 ? { ...item, content: item.content + delta } : item));
            }
            if (event?.orion_status?.detail) setStatus(event.orion_status.detail.toUpperCase());
          } catch {}
        }
      };
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        consume(decoder.decode(value, { stream: true }));
      }
      consume(decoder.decode() + "\n\n");
      if (speakReplies && full && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(full.slice(0, 3500));
        utterance.lang = navigator.language || "hi-IN";
        window.speechSynthesis.speak(utterance);
      }
      setStatus("AI CORE CONNECTED");
    } catch (cause) {
      if (cause?.name !== "AbortError") {
        setError(cause?.message || "Request could not be completed.");
        setMessages((old) => old.map((item, index) => index === old.length - 1 && !item.content ? { ...item, content: "Request could not be completed. Please retry." } : item));
        setStatus("ATTENTION REQUIRED");
      }
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  }, [input, mode, busy, messages, speakReplies]);

  const runFeature = (item) => {
    if (item.action === "agent") {
      setMode("agent");
      document.getElementById("poster-chat")?.scrollIntoView({ behavior: "smooth", block: "center" });
    } else if (item.action === "galaxy") {
      document.getElementById("poster-galaxy")?.scrollIntoView({ behavior: "smooth", block: "center" });
    } else if (item.action === "hologram") {
      document.getElementById("poster-main-panel")?.scrollIntoView({ behavior: "smooth", block: "center" });
    } else if (item.action === "memory") {
      setMode("agent");
      setInput("Meri is conversation ka context summarize karo aur batao ki kaunsi memory persistent hai aur kaunsi sirf current chat context hai.");
      document.getElementById("poster-chat")?.scrollIntoView({ behavior: "smooth", block: "center" });
    } else if (item.prompt) {
      setMode("agent");
      setInput(item.prompt);
      document.getElementById("poster-chat")?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  const startNewChat = () => {
    if (busy) abortRef.current?.abort();
    setMessages([]);
    setInput("");
    setError("");
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  };

  const toggleMic = () => {
    if (!recognitionRef.current) { setError("This browser does not support speech recognition. Type your message instead."); return; }
    if (listening) { recognitionRef.current.stop(); setListening(false); return; }
    setError("");
    try { recognitionRef.current.start(); setListening(true); }
    catch (cause) { setError(cause?.message || "Could not start microphone."); }
  };

  const webStatus = capabilities?.web_research?.status === "enabled_with_provider_fallback" ? "PROVIDER-DEPENDENT" : "CHECK STATUS";
  const browserReady = capabilities?.interactive_browser?.status === "enabled";

  return <main className="dharm-experience poster-app">
    <div className="poster-stars" aria-hidden="true" />
    <header className="poster-topbar">
      <a className="poster-brand" href="/dharm/" aria-label="DHARM AI home"><span className="poster-brand-mark">D</span><span className="poster-brand-copy">DHARM AI<small>The Next-Gen AGI Platform</small></span></a>
      <div className="poster-orion-brand"><span>✦</span><div>ORION AI<small>Your Intelligent Companion</small></div></div>
      <div className="poster-system-status"><i />{status}</div>
    </header>

    <div className="poster-nav">
      <button type="button" className={mode === "agent" ? "active" : ""} onClick={() => setMode(mode === "agent" ? "chat" : "agent")} aria-pressed={mode === "agent"}>Agent mode: {mode === "agent" ? "On" : "Off"}</button>
      <a href="#poster-galaxy">Galaxy Center</a>
      <a href="/dharm/workspace">Workspace</a>
      <button type="button" onClick={startNewChat}>New chat</button>
    </div>

    <div className="poster-layout">
      <div className="poster-ai-avatar" aria-hidden="true"><span>✦</span></div>
      <aside className="poster-rail poster-left" aria-label="DHARM AI capabilities">
        {LEFT_FEATURES.map((item) => <FeatureCard key={item.id} item={item} onAction={runFeature} />)}
      </aside>

      <section className="poster-main-panel" id="poster-main-panel">
        <div className="poster-panel-head">
          <span className="poster-panel-logo">D</span>
          <div><strong>DHARM AI</strong><small>INTELLIGENCE CORE</small></div>
          <span className="poster-head-indicator"><i /> ONLINE UI</span>
        </div>

        <div className="poster-mode-row">
          <button type="button" className={mode === "agent" ? "selected" : ""} onClick={() => setMode("agent")}>✦ Agent mode: {mode === "agent" ? "On" : "Off"}</button>
          <a href="#poster-galaxy">🪐 Galaxy Center</a>
          <a href="/dharm/workspace">▱ Workspace</a>
        </div>

        <div className="poster-welcome">
          <h1>✨ Welcome to DHARM AI ✨</h1>
          <p>ORION AI Galaxy Interface</p>
        </div>

        <div className="poster-galaxy-wrap" id="poster-galaxy">
          <UniverseWorld />
        </div>

        <div className="poster-action-grid">
          <button type="button" onClick={() => runFeature(LEFT_FEATURES[1])}>📰 Live News (India)</button>
          <button type="button" onClick={() => runFeature(RIGHT_FEATURES[2])}>⌕ Web Research</button>
          <a href="/dharm/workspace">▣ Create Project</a>
          <button type="button" onClick={() => { setMode("chat"); setInput("Bhagavad Gita ka ek shlok aur uska saral Hindi arth batao."); document.getElementById("poster-chat")?.scrollIntoView({ behavior: "smooth" }); }}>📖 Bhagavad Gita</button>
          <button type="button" onClick={() => { setMode("agent"); setInput("Is data ka analysis karo. Findings, assumptions aur sources alag-alag batao: "); document.getElementById("poster-chat")?.scrollIntoView({ behavior: "smooth" }); }}>▥ Analyze Data</button>
          <button type="button" onClick={() => runFeature(RIGHT_FEATURES[0])}>🪐 Galaxy Explore</button>
        </div>

        <section className="poster-chat" id="poster-chat" aria-label="DHARM AI chat">
          <div className="poster-chat-heading"><span>✦</span><div><strong>Talk to DHARM AI</strong><small>{mode === "agent" ? "AGENT MODE ACTIVE" : "CHAT MODE"}</small></div>
            <div className="poster-chat-switch"><button type="button" className={mode === "chat" ? "selected" : ""} onClick={() => setMode("chat")}>CHAT</button><button type="button" className={mode === "agent" ? "selected" : ""} onClick={() => setMode("agent")}>AGENT</button></div>
          </div>
          <div className="poster-messages" ref={messagesRef}>
            {messages.length === 0 && <div className="poster-empty">Ask anything in Hindi / Hinglish…<small>Research · Create · Analyze · Learn</small></div>}
            {messages.map((message, index) => <article className={"poster-message " + message.role} key={index}><b>{message.role === "user" ? "YOU" : "DHARM AI"}</b><p>{message.content || (busy && index === messages.length - 1 ? "Thinking…" : "")}</p></article>)}
            <div ref={chatEndRef} />
          </div>
          {error && <p className="poster-error" role="alert">{error}</p>}
          <form className="poster-composer" onSubmit={(event) => { event.preventDefault(); send(); }}>
            <span className="poster-composer-spark">✧</span>
            <input value={input} onChange={(event) => setInput(event.target.value)} placeholder={listening ? "Listening… speak now" : "Ask anything in Hindi / Hinglish…"} disabled={busy} aria-label="Message DHARM AI" />
            <button className={"poster-mic " + (listening ? "listening" : "")} type="button" onClick={toggleMic} disabled={!voiceAvailable || busy} aria-label="Voice input">{listening ? "■" : "🎙"}</button>
            <button className="poster-send" type="submit" disabled={busy || !input.trim()} aria-label="Send message">{busy ? "…" : "➤"}</button>
          </form>
          <div className="poster-chat-foot"><span>{busy ? status : (mode === "agent" ? "AGENT READY · VERIFYING SOURCES" : "STREAMING CHAT")}</span><label><input type="checkbox" checked={speakReplies} onChange={(event) => setSpeakReplies(event.target.checked)} /> Read replies aloud</label></div>
        </section>
        <div className="poster-credit">⟵ Powered by Dharm AI ⟶</div>
      </section>

      <aside className="poster-rail poster-right" aria-label="ORION AI capabilities">
        {RIGHT_FEATURES.map((item) => <FeatureCard key={item.id} item={item} onAction={runFeature} />)}
      </aside>
    </div>

    <section className="poster-lower-world">
      <div className="poster-culture-card"><span>नमस्ते</span><b>🙏</b><small>सादर स्वागत</small></div>
      <div className="poster-earth"><div className="poster-earth-grid" /><strong>भारत</strong><small>DHARM AI · INDIA NODE</small></div>
      <div className="poster-culture-card gita"><span>Bhagavad Gita</span><b>📖</b><small>जीवन का ज्ञान · AI के साथ</small></div>
    </section>

    <footer className="poster-footer">
      <div className="poster-platform"><span>🤖</span><strong>Android</strong><small>APK / PWA</small></div>
      <div className="poster-platform"><span>▶</span><strong>Play Store</strong><small>Publishing planned</small></div>
      <div className="poster-footer-credit">Powered by <b>Dharm AI</b></div>
      <div className="poster-creator">◉ Creator: <b>Dharmraj jat</b></div>
    </footer>
    {!browserReady && <p className="poster-capability-note">Cloud Browser control is intentionally marked unavailable until provider-side egress isolation is verified. Web research status: {webStatus}.</p>}
  </main>;
}
