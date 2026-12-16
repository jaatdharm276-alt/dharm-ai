"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import UniverseWorld from "./experience/universe-world";
import "./galaxy-home.css";

const HISTORY_KEY = "dharm-ai:chat-history:v1";
const ACTIONS = [
  ["📰", "Live News (India)", "आज की भारतीय खबरें विश्वसनीय स्रोतों के साथ"],
  ["🔎", "Web Research", "Sources और publication time के साथ research"],
  ["▣", "Create Project", "नया software या project plan करें"],
  ["📖", "Bhagavad Gita", "गीता के श्लोक और उनका अर्थ"],
  ["▥", "Analyze Data", "Data, reports और files का विश्लेषण"],
  ["🪐", "Galaxy Explore", "DHARM AI universe explore करें"],
];
const LEFT = [
  ["🧠", "AGI Agent", "Plan · Reason · Act"],
  ["🌐", "Real-time News", "India & Global"],
  ["</>", "Project Builder", "Code · App · AI"],
  ["▱", "Workspace", "Files · Docs · Run"],
  ["▤", "Memory (Long-term)", "Remember · Learn"],
];
const RIGHT = [
  ["🪐", "Galaxy Center", "Explore · Simulate · Learn"],
  ["▧", "Holographic UI", "3D · Immersive · Future"],
  ["⌕", "Web Research", "Real Sources · Verified"],
  ["▣", "Cloud Browser", "Disabled · Security pending"],
  ["⬡", "Multi-Tool Agent", "Use · Combine · Automate"],
];

function SpiralGalaxy() {
  return <div className="gh-galaxy" aria-label="Animated holographic spiral galaxy">
    <div className="gh-galaxy-core" />
    <div className="gh-galaxy-ring ring-one" />
    <div className="gh-galaxy-ring ring-two" />
    <div className="gh-galaxy-ring ring-three" />
    <div className="gh-galaxy-particles" />
  </div>;
}

function CapabilityCard({ item, side }) {
  const [icon, title, detail] = item;
  const disabled = title === "Cloud Browser";
  return <article className={"gh-capability " + (side || "") + (disabled ? " is-disabled" : "")}>
    <span className="gh-cap-icon">{icon}</span>
    <strong>{title}</strong>
    <small>{detail}</small>
    <span className="gh-cap-state">{disabled ? "NOT ENABLED" : "OPEN ↗"}</span>
  </article>;
}

export default function DharmGalaxyHome() {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [agentMode, setAgentMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("ONLINE UI");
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
      if (Array.isArray(saved)) setMessages(saved.filter(m => m && ["user","assistant"].includes(m.role) && typeof m.content === "string").slice(-60));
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
    recognition.onerror = event => { setListening(false); if (!["aborted","no-speech"].includes(event.error)) setError("Microphone: " + event.error); };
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
    const prior = messages.slice(-20).map(({role,content}) => ({role,content}));
    setInput(""); setError(""); setBusy(true);
    setStatus(forcedAgent ? "AGENT EXECUTING" : "THINKING");
    setMessages(old => [...old, {role:"user",content:message}, {role:"assistant",content:""}]);
    try {
      const response = await fetch(forcedAgent ? "/api/dharm/agent" : "/api/dharm/chat", {
        method:"POST", headers:{"Content-Type":"application/json",Accept:"text/event-stream"},
        body:JSON.stringify({message,messages:prior,taskMode:forcedAgent?"agent":"chat"}), cache:"no-store"
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || "Request failed (" + response.status + ")");
      }
      if (!response.body) throw new Error("Streaming response unavailable");
      const reader = response.body.getReader(); readerRef.current = reader;
      const decoder = new TextDecoder(); let buffer = "", full = "";
      const append = delta => {
        full += delta;
        setMessages(old => old.map((m,i) => i === old.length - 1 ? {...m,content:m.content + delta} : m));
      };
      const parseFrames = chunk => {
        buffer += chunk;
        const frames = buffer.split("\n\n"); buffer = frames.pop() || "";
        for (const frame of frames) {
          const line = frame.split("\n").find(x => x.startsWith("data:"));
          if (!line) continue;
          const data = line.slice(5).trim(); if (!data || data === "[DONE]") continue;
          try {
            const event = JSON.parse(data);
            const delta = event?.choices?.[0]?.delta?.content;
            if (typeof delta === "string") append(delta);
            if (event?.orion_status?.detail) setStatus(String(event.orion_status.detail).toUpperCase());
          } catch {}
        }
      };
      while (true) {
        const {value,done} = await reader.read();
        if (done) break;
        parseFrames(decoder.decode(value,{stream:true}));
      }
      parseFrames(decoder.decode() + "\n\n");
      if (speakReplies && full && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(full.slice(0,3500));
        utterance.lang = navigator.language || "hi-IN";
        window.speechSynthesis.speak(utterance);
      }
      setStatus("ONLINE UI");
    } catch (cause) {
      setError(cause?.message || "Could not complete request");
      setMessages(old => old.map((m,i) => i === old.length - 1 && !m.content ? {...m,content:"यह अनुरोध पूरा नहीं हो पाया। कृपया दोबारा प्रयास करें।"} : m));
      setStatus("ATTENTION REQUIRED");
    } finally { setBusy(false); readerRef.current = null; }
  }, [input,agentMode,busy,messages,speakReplies]);

  function toggleMic() {
    if (!recognitionRef.current) { setError("इस browser में voice input उपलब्ध नहीं है। आप typing कर सकते हैं।"); return; }
    if (listening) recognitionRef.current.stop();
    else { setError(""); try { recognitionRef.current.start(); setListening(true); } catch (e) { setError(e.message); } }
  }

  function startNewChat() {
    if (busy) readerRef.current?.cancel?.().catch?.(() => {});
    setMessages([]); setInput(""); setError(""); setBusy(false); setStatus("ONLINE UI");
  }

  function runAction(title) {
    const prompts = {
      "Live News (India)":"आज की भारत और दुनिया की ताज़ा खबरें विश्वसनीय स्रोतों, publication time और citations के साथ बताओ।",
      "Web Research":"इस विषय पर विश्वसनीय स्रोतों के साथ web research करो: ",
      "Create Project":"मेरे लिए एक नया software project plan करो। पहले requirements और architecture बताओ।",
      "Bhagavad Gita":"भगवद्गीता का एक महत्वपूर्ण श्लोक, उसका हिंदी अर्थ और आज के जीवन में उसका उपयोग बताओ।",
      "Analyze Data":"मैं अपना data दूँगा। उसका विश्लेषण करके निष्कर्ष और limitations बताओ।",
      "Galaxy Explore":"DHARM AI के systems और capabilities समझाओ।",
    };
    if (title === "Web Research") { setInput(prompts[title]); textareaRef.current?.focus(); return; }
    sendMessage(prompts[title] || title, title === "Live News (India)" ? true : agentMode);
  }

  return <main className="dharm-galaxy-home">
    <div className="gh-starfield" aria-hidden="true" />
    <header className="gh-brandbar">
      <a className="gh-brand gh-dharm-brand" href="/dharm/"><span className="gh-infinity">∞</span><span><b>DHARM AI</b><small>The Next-Gen AGI Platform</small></span></a>
      <a className="gh-brand gh-orion-brand" href="/dharm/"><span className="gh-orion-star">✦</span><span><b>ORION AI</b><small>Your Intelligent Companion</small></span></a>
    </header>

    <div className="gh-mobile-nav" aria-label="Mobile navigation">
      <a href="/dharm/">⌂ <span>Home</span></a><a href="#gh-chat">▤ <span>Chat</span></a><a href="/dharm/experience">🪐 <span>Galaxy</span></a><a href="/dharm/workspace">▱ <span>Workspace</span></a><a href="#gh-capabilities">▦ <span>Tools</span></a><button onClick={startNewChat}>＋ <span>New</span></button>
    </div>

    <section className="gh-stage">
      <div className="gh-ai-head" aria-label="Holographic AI avatar"><div className="gh-head-halo" /><div className="gh-head-orbit orbit-a" /><div className="gh-head-orbit orbit-b" /><div className="gh-head-silhouette"><i/><b/><span/></div><div className="gh-forehead-star">✧</div></div>

      <aside className="gh-side gh-left">{LEFT.map((item,i)=><CapabilityCard key={item[1]} item={item} side={"left-card card-"+i}/>)}</aside>
      <aside className="gh-side gh-right">{RIGHT.map((item,i)=><CapabilityCard key={item[1]} item={item} side={"right-card card-"+i}/>)}</aside>

      <section className="gh-app-window">
        <header className="gh-app-header">
          <div className="gh-app-identity"><span className="gh-d-mark">D</span><span><b>DHARM AI</b><small>INTELLIGENCE CORE</small></span></div>
          <div className="gh-app-controls"><span className="gh-online"><i/> {status}</span><button onClick={startNewChat} aria-label="New chat">＋</button><a href="/dharm/workspace" aria-label="Workspace">▱</a></div>
        </header>
        <nav className="gh-app-pills"><button className={agentMode?"active":""} onClick={()=>setAgentMode(v=>!v)}>✦ Agent mode: {agentMode?"On":"Off"}</button><a href="/dharm/experience">🪐 Galaxy Center</a><a href="/dharm/workspace">▱ Workspace</a><button onClick={startNewChat}>New chat</button></nav>
        <div className="gh-welcome"><h1>✨ Welcome to DHARM AI ✨</h1><p>ORION AI Galaxy Interface</p></div>
        <SpiralGalaxy />
        <div className="gh-system-tags"><span>🔵 DHARM AI CORE</span><span>🔹 AGENT</span><span>🩵 RESEARCH</span><span>🟣 WORKSPACE</span><span>🟢 VOICE</span></div>
        <div className="gh-quick-actions">{ACTIONS.map(([icon,title])=><button key={title} onClick={()=>runAction(title)}><span>{icon}</span>{title}</button>)}</div>

        <section className="gh-chat" id="gh-chat">
          <header className="gh-chat-heading"><span className="gh-chat-spark">✦</span><span><b>Talk to DHARM AI</b><small>{agentMode?"AGENT MODE ACTIVE":"CHAT MODE"}</small></span><div className="gh-chat-modes"><button className={!agentMode?"selected":""} onClick={()=>setAgentMode(false)}>CHAT</button><button className={agentMode?"selected":""} onClick={()=>setAgentMode(true)}>AGENT</button></div></header>
          <div className="gh-messages" ref={messagePaneRef} aria-live="polite">
            {messages.length===0 ? <div className="gh-empty"><span>Ask anything in Hindi / Hinglish...</span><small>Research · Create · Analyze · Learn</small></div> : messages.map((m,i)=><article key={i} className={"gh-message "+m.role}><b>{m.role==="user"?"YOU":"DHARM AI"}</b><p>{m.content || (busy && i===messages.length-1?"Thinking…":"")}</p></article>)}
          </div>
          {error && <p className="gh-error" role="alert">{error}</p>}
          <form className="gh-composer" onSubmit={e=>{e.preventDefault();sendMessage();}}>
            <span className="gh-composer-spark">✧</span><textarea ref={textareaRef} value={input} onChange={e=>setInput(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();sendMessage();}}} placeholder="Ask anything in Hindi / Hinglish..." aria-label="Ask DHARM AI" rows={1} maxLength={12000} disabled={busy}/>
            <button type="button" className={"gh-mic "+(listening?"listening":"")} onClick={toggleMic} aria-label="Voice input" disabled={!voiceSupported||busy}>🎙</button><button type="submit" className="gh-send" disabled={busy||!input.trim()} aria-label="Send">{busy?"…":"➤"}</button>
          </form>
          <div className="gh-chat-meta"><span>{busy?status:"STREAMING CHAT"}</span><label><input type="checkbox" checked={speakReplies} onChange={e=>setSpeakReplies(e.target.checked)}/> Read replies aloud</label></div>
          <div className="gh-powered">← Powered by Dharm AI →</div>
        </section>
      </section>
    </section>

    <section className="gh-capability-grid" id="gh-capabilities">
      {[...LEFT,...RIGHT].map((item,i)=><CapabilityCard key={item[1]} item={item} side={i>=5?"right-card":""}/>)}
    </section>

    <section className="gh-india-section">
      <div className="gh-india-globe"><div className="gh-globe-grid"/><strong>भारत</strong><small>DHARM AI · INDIA NODE</small><span>🇮🇳</span></div>
      <div className="gh-culture-cards"><article><em>Namaste</em><b>🙏</b><span>सादर स्वागत</span></article><article><em>Bhagavad Gita</em><b>📖</b><span>जीवन का ज्ञान · AI के साथ</span></article></div>
    </section>

    <UniverseWorld />
    <footer className="gh-footer">
      <div className="gh-platform-badges"><span>🤖 <b>Android</b><small>APK / PWA · Coming Soon</small></span><span>▶ <b>Play Store</b><small>Publishing planned</small></span></div>
      <p>Powered by <b>Dharm AI</b></p><div className="gh-creator">◉ Creator: <strong>Dharmraj jat</strong></div>
      <small className="gh-security-note">Cloud Browser remains disabled until provider-side egress isolation is verified.</small>
    </footer>
  </main>;
}
