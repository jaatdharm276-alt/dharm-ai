"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import "./experience.css";
import MarkdownMessage from "./markdown-message";
import UniverseWorld from "./universe-world";

const QUICK_ACTIONS = [
  { icon: "✦", title: "AI Chat", detail: "Talk with DHARM AI", href: "/dharm/" },
  { icon: "⌘", title: "Agent", detail: "Run multi-step tasks", mode: "agent" },
  { icon: "⌕", title: "Web Research", detail: "Research with sources", prompt: "Research this topic with reliable sources: " },
  { icon: "▤", title: "Workspace", detail: "Private files and notes", href: "/dharm/workspace" },
];

function GalaxyCanvas() {
  const canvasRef = useRef(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    let frame = 0, raf = 0, width = 0, height = 0, stars = [];
    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 1.6);
      width = rect.width; height = rect.height;
      canvas.width = Math.floor(width * dpr); canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      stars = Array.from({ length: Math.min(360, Math.floor(width * height / 2100)) }, () => ({
        angle: Math.random() * Math.PI * 2, radius: Math.random() * Math.max(width, height) * .58,
        size: Math.random() * 1.7 + .25, speed: (Math.random() * .0008 + .00015) * (Math.random() > .5 ? 1 : -1),
        alpha: Math.random() * .65 + .2, arm: Math.floor(Math.random() * 4)
      }));
    };
    const draw = () => {
      frame += 1; ctx.clearRect(0, 0, width, height);
      const cx = width * .5, cy = height * .47;
      const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, Math.min(width, height) * .43);
      glow.addColorStop(0, "rgba(83,154,255,.19)"); glow.addColorStop(.38, "rgba(93,74,220,.09)"); glow.addColorStop(1, "rgba(4,8,22,0)");
      ctx.fillStyle = glow; ctx.fillRect(0, 0, width, height);
      for (const s of stars) {
        s.angle += s.speed;
        const twist = s.angle + s.radius * .0024 + s.arm * Math.PI / 2;
        const x = cx + Math.cos(twist) * s.radius;
        const y = cy + Math.sin(twist) * s.radius * .56;
        const pulse = .65 + Math.sin(frame * .025 + s.radius) * .3;
        ctx.beginPath(); ctx.fillStyle = `rgba(190,218,255,${s.alpha * pulse})`;
        ctx.arc(x, y, s.size, 0, Math.PI * 2); ctx.fill();
      }
      for (let i = 0; i < 3; i++) {
        ctx.beginPath(); ctx.ellipse(cx, cy, 92 + i * 30, 30 + i * 10, -.22, frame * .001 + i, frame * .001 + i + Math.PI * 1.55);
        ctx.strokeStyle = `rgba(108,166,255,${.18 - i * .035})`; ctx.lineWidth = 1; ctx.stroke();
      }
      raf = requestAnimationFrame(draw);
    };
    resize(); const observer = new ResizeObserver(resize); observer.observe(canvas); draw();
    return () => { cancelAnimationFrame(raf); observer.disconnect(); };
  }, []);
  return <canvas ref={canvasRef} className="dharm-galaxy-canvas" aria-hidden="true" />;
}

export default function DharmExperience() {
  const [mode, setMode] = useState("chat");
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceAvailable, setVoiceAvailable] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(true);
  const [status, setStatus] = useState("SYSTEM ONLINE");
  const [error, setError] = useState("");
  const recognitionRef = useRef(null);
  const messagesRef = useRef(null);
  const stickToBottomRef = useRef(true);

  useEffect(() => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    setVoiceAvailable(Boolean(SR));
    if (!SR) return;
    const recognition = new SR();
    recognition.lang = navigator.language || "hi-IN";
    recognition.continuous = false; recognition.interimResults = true;
    recognition.onresult = (event) => {
      const finalText = Array.from(event.results || []).filter(x => x.isFinal).map(x => x[0]?.transcript || "").join("");
      if (finalText) setInput(v => v ? v + " " + finalText : finalText);
    };
    recognition.onerror = (event) => { setListening(false); if (event.error !== "no-speech" && event.error !== "aborted") setError("Voice input: " + event.error); };
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    return () => { recognition.onresult = null; recognition.onerror = null; recognition.onend = null; recognition.abort(); };
  }, []);

  useEffect(() => {
    const pane = messagesRef.current;
    if (!pane) return;
    const onScroll = () => {
      stickToBottomRef.current = pane.scrollHeight - pane.scrollTop - pane.clientHeight < 72;
    };
    pane.addEventListener("scroll", onScroll, { passive: true });
    return () => pane.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const pane = messagesRef.current;
    if (pane && stickToBottomRef.current) pane.scrollTop = pane.scrollHeight;
  }, [messages]);

  const send = useCallback(async (text = input, requestedMode = mode) => {
    const prompt = String(text || "").trim();
    if (!prompt || busy) return;
    setInput(""); setError(""); setBusy(true); setStatus(requestedMode === "agent" ? "AGENT EXECUTING" : "THINKING");
    const history = messages.slice(-16).map(({ role, content }) => ({ role, content }));
    setMessages(old => [...old, { role: "user", content: prompt }, { role: "assistant", content: "" }]);
    try {
      const response = await fetch(requestedMode === "agent" ? "/api/dharm/agent" : "/api/dharm/chat", {
        method: "POST", headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: JSON.stringify({ message: prompt, messages: history, taskMode: requestedMode === "agent" ? "agent" : "chat" }),
        cache: "no-store"
      });
      if (!response.ok) { const payload = await response.json().catch(() => ({})); throw new Error(payload.error || "Request failed (" + response.status + ")"); }
      if (!response.body) throw new Error("Streaming response unavailable");
      const reader = response.body.getReader(), decoder = new TextDecoder();
      let buffer = "", full = "";
      const consume = (chunk) => {
        buffer += chunk;
        const frames = buffer.split("\n\n"); buffer = frames.pop() || "";
        for (const frame of frames) {
          const line = frame.split("\n").find(x => x.startsWith("data:"));
          if (!line) continue;
          const data = line.slice(5).trim(); if (!data || data === "[DONE]") continue;
          try {
            const event = JSON.parse(data);
            const delta = event?.choices?.[0]?.delta?.content;
            if (typeof delta === "string") { full += delta; setMessages(old => old.map((m,i) => i === old.length - 1 ? { ...m, content: m.content + delta } : m)); }
            if (event?.orion_status?.detail) setStatus(event.orion_status.detail.toUpperCase());
          } catch {}
        }
      };
      while (true) { const { value, done } = await reader.read(); if (done) break; consume(decoder.decode(value, { stream: true })); }
      consume(decoder.decode() + "\n\n");
      if (speakReplies && full && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(full.slice(0, 3500));
        utterance.lang = navigator.language || "hi-IN"; window.speechSynthesis.speak(utterance);
      }
      setStatus("SYSTEM ONLINE");
    } catch (e) {
      setError(e?.message || "Could not complete request");
      setMessages(old => old.map((m,i) => i === old.length - 1 && !m.content ? { ...m, content: "Request could not be completed. Please retry." } : m));
      setStatus("ATTENTION REQUIRED");
    } finally { setBusy(false); }
  }, [input, mode, busy, messages, speakReplies]);

  function toggleMic() {
    if (!recognitionRef.current) { setError("This browser does not support speech recognition. You can still type."); return; }
    if (listening) recognitionRef.current.stop(); else { setError(""); recognitionRef.current.start(); setListening(true); }
  }

  return <main className="dharm-experience">
    <GalaxyCanvas />
    <header className="dx-topbar">
      <a className="dx-brand" href="/dharm/"><span className="dx-brand-mark">✦</span><span>DHARM AI<small>POWERED BY DHARM AI</small></span></a>
      <div className="dx-system"><i /> {status}</div>
      <a className="dx-exit" href="/dharm/">EXIT EXPERIENCE ↗</a>
    </header>

    <section className="dx-hero">
      <div className="dx-kicker">AN INTELLIGENT UNIVERSE · DHARM AI CORE</div>
      <h1>Beyond <span>Intelligence.</span></h1>
      <p>One core. Every capability. Your universe of intelligence.</p>
      <div className="dx-core-stage">
        <div className="dx-orbit dx-orbit-a" /><div className="dx-orbit dx-orbit-b" /><div className="dx-orbit dx-orbit-c" />
        <div className="dx-core-halo" /><div className="dx-core"><span>✦</span><b>DHARM</b><small>AI CORE</small></div>
        <div className="dx-core-caption">LIVING CORE <span>● ACTIVE</span></div>
      </div>
    </section>

    <section className="dx-command">
      <div className="dx-section-heading"><div><span className="dx-kicker">YOUR CONTROL PLANE</span><h2>Command Center</h2></div><span className="dx-live-pill">● ALL SYSTEMS READY</span></div>
      <div className="dx-capability-grid">
        {QUICK_ACTIONS.map(item => <a key={item.title} className="dx-capability" href={item.href || "#agent-console"} onClick={item.mode ? (e) => { e.preventDefault(); setMode(item.mode); document.getElementById("agent-console")?.scrollIntoView({ behavior: "smooth" }); } : item.prompt ? (e) => { e.preventDefault(); setInput(item.prompt); document.getElementById("agent-input")?.focus(); } : undefined}>
          <span className="dx-cap-icon">{item.icon}</span><b>{item.title}</b><small>{item.detail}</small><span className="dx-open">OPEN ↗</span>
        </a>)}
      </div>
    </section>

    <section className="dx-agent" id="agent-console">
      <div className="dx-section-heading"><div><span className="dx-kicker">CONVERSATIONAL INTELLIGENCE</span><h2>Talk to your Agent</h2></div><span className="dx-live-pill">VOICE + TEXT</span></div>
      <div className="dx-chat-shell">
        <div className="dx-chat-head"><div className="dx-avatar">✦</div><div><b>DHARM AI</b><small>Independent AI · {mode === "agent" ? "Agent mode" : "Chat mode"}</small></div>
          <div className="dx-mode"><button className={mode === "chat" ? "selected" : ""} onClick={() => setMode("chat")}>CHAT</button><button className={mode === "agent" ? "selected" : ""} onClick={() => setMode("agent")}>AGENT</button></div>
        </div>
        <div className="dx-messages" ref={messagesRef} aria-live="polite">
          {messages.length === 0 && <div className="dx-welcome"><span>✦</span><b>What shall we explore?</b><p>Ask a question, start research, or give DHARM AI a task.</p><div className="dx-suggestions"><button onClick={() => send("Explain how an AI agent works", "chat")}>Explain AI agents</button><button onClick={() => { setMode("agent"); send("Research the latest developments in open-source AI agents with sources", "agent"); }}>Start research</button></div></div>}
          {messages.map((m,i) => <article className={"dx-message " + m.role} key={i}><span>{m.role === "user" ? "YOU" : "DHARM AI"}</span>{m.content ? <MarkdownMessage content={m.content}/> : <p>{busy && i === messages.length - 1 ? "Thinking…" : ""}</p>}</article>)}
        </div>
        {error && <div className="dx-error" role="alert">{error}</div>}
        <form className="dx-composer" onSubmit={e => { e.preventDefault(); send(); }}>
          <button type="button" className={"dx-mic " + (listening ? "listening" : "")} onClick={toggleMic} aria-label={listening ? "Stop voice input" : "Start voice input"} title={voiceAvailable ? "Voice input" : "Voice input unsupported"}>🎙</button>
          <input id="agent-input" value={input} onChange={e => setInput(e.target.value)} placeholder={listening ? "Listening… speak now" : "Message DHARM AI…"} disabled={busy}/>
          <button type="submit" className="dx-send" disabled={busy || !input.trim()}>{busy ? "…" : "SEND ↗"}</button>
        </form>
        <div className="dx-chat-foot"><span>{voiceAvailable ? "VOICE INPUT AVAILABLE" : "TEXT INPUT"} · HTTPS REQUIRED FOR MIC</span><label><input type="checkbox" checked={speakReplies} onChange={e => setSpeakReplies(e.target.checked)}/> READ REPLIES ALOUD</label></div>
      </div>
    </section>

    <UniverseWorld />
    <footer className="dx-footer">DHARM AI <span>·</span> POWERED BY DHARM AI <span>·</span> CREATED BY DHARMRAJ JAT</footer>
  </main>;
}
