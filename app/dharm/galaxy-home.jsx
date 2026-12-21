"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import UniverseWorld from "./experience/universe-world";
import MarkdownMessage from "./experience/markdown-message";
import { getDharmAssistantDelta } from "../../lib/dharm-stream-events.mjs";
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
  return <div className="gh-galaxy" role="img" aria-label="Animated holographic spiral galaxy">
    <svg className="gh-galaxy-art" viewBox="0 0 720 300" aria-hidden="true">
      <defs>
        <radialGradient id="gh-g-core"><stop stopColor="#fff"/><stop offset=".18" stopColor="#f2d7ff"/><stop offset=".42" stopColor="#9b7cff"/><stop offset="1" stopColor="#172b8a" stopOpacity="0"/></radialGradient>
        <linearGradient id="gh-g-arm" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#70f6ff" stopOpacity="0"/><stop offset=".38" stopColor="#63dfff"/><stop offset=".68" stopColor="#a68cff"/><stop offset="1" stopColor="#70eaff" stopOpacity="0"/></linearGradient>
        <filter id="gh-g-glow"><feGaussianBlur stdDeviation="5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
      </defs>
      <g fill="none" stroke="url(#gh-g-arm)" strokeWidth="5" filter="url(#gh-g-glow)" strokeLinecap="round">
        <path d="M360 150 C445 92 548 100 590 143 C633 188 554 229 473 207 C387 184 319 107 238 104 C145 101 107 173 174 216 C246 263 342 214 381 164 C424 110 391 61 333 57 C265 52 207 97 181 139"/>
        <path d="M360 150 C275 208 172 200 130 157 C87 112 166 71 247 93 C333 116 401 193 482 196 C575 199 613 127 546 84 C474 37 378 86 339 136 C296 190 329 239 387 243 C455 248 513 203 539 161"/>
        <path d="M360 150 C430 130 496 144 514 171 C532 198 481 211 433 188 C379 162 341 110 289 109 C231 108 205 153 239 184 C276 218 344 198 370 164"/>
      </g>
      <g fill="#b7f8ff" opacity=".9"><circle cx="155" cy="122" r="2"/><circle cx="550" cy="209" r="2.5"/><circle cx="472" cy="66" r="2"/><circle cx="252" cy="237" r="2"/></g>
      <circle cx="360" cy="150" r="49" fill="url(#gh-g-core)" filter="url(#gh-g-glow)"/>
      <circle cx="360" cy="150" r="8" fill="#fff"/>
    </svg>
    <span className="gh-galaxy-caption">DHARM GALACTIC CORE</span>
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
            const delta = getDharmAssistantDelta(event);
            if (delta) append(delta);
            // Internal agent lifecycle events are intentionally not rendered in the user-facing UI.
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
      <div className="gh-ai-head" role="img" aria-label="Holographic humanoid AI avatar">
        <div className="gh-head-halo" />
        <div className="gh-head-orbit orbit-a" /><div className="gh-head-orbit orbit-b" /><div className="gh-head-orbit orbit-c" />
        <svg className="gh-human-avatar" viewBox="0 0 240 280" aria-hidden="true">
          <defs>
            <linearGradient id="gh-face" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#e9ffff"/><stop offset=".25" stopColor="#7bdfff"/><stop offset=".62" stopColor="#246bb4"/><stop offset="1" stopColor="#071b48"/></linearGradient>
            <linearGradient id="gh-body" x1="0" y1="0" x2="1" y2="0"><stop stopColor="#0c2c62"/><stop offset=".5" stopColor="#8ceeff"/><stop offset="1" stopColor="#10275b"/></linearGradient>
            <filter id="gh-human-glow"><feGaussianBlur stdDeviation="4" result="blur"/><feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
          </defs>
          <path d="M42 276 Q47 215 91 194 L91 177 Q66 154 66 111 L66 79 Q66 25 120 18 Q174 25 174 79 L174 111 Q174 154 149 177 L149 194 Q193 215 198 276Z" fill="url(#gh-body)" stroke="#a9f5ff" strokeWidth="2" filter="url(#gh-human-glow)"/>
          <path d="M77 104 Q72 40 120 34 Q168 40 163 104 L157 143 Q150 169 120 181 Q90 169 83 143Z" fill="url(#gh-face)" stroke="#c8fbff" strokeWidth="2"/>
          <path d="M82 105 Q99 93 111 103 M129 103 Q143 93 158 105" fill="none" stroke="#d9ffff" strokeWidth="4" strokeLinecap="round"/>
          <path d="M89 116 Q101 110 111 116 M129 116 Q140 110 151 116" fill="none" stroke="#073d83" strokeWidth="3" strokeLinecap="round"/>
          <path d="M120 112 L116 137 L123 140 M104 155 Q120 163 136 155" fill="none" stroke="#d9ffff" strokeWidth="2.5" strokeLinecap="round"/>
          <path d="M101 189 L120 218 L139 189" fill="none" stroke="#c5fbff" strokeWidth="2" opacity=".8"/>
          <path d="M120 5 L126 20 L142 26 L126 32 L120 48 L114 32 L98 26 L114 20Z" fill="#fff" filter="url(#gh-human-glow)"/>
        </svg>
        <span className="gh-avatar-label">DHARM AI · NEURAL CORE</span>
      </div>

      <aside className="gh-side gh-left">{LEFT.map((item,i)=><CapabilityCard key={item[1]} item={item} side={"left-card card-"+i}/>)}</aside>
      <aside className="gh-side gh-right">{RIGHT.map((item,i)=><CapabilityCard key={item[1]} item={item} side={"right-card card-"+i}/>)}</aside>

      <section className="gh-app-window">
        <header className="gh-app-header">
          <div className="gh-app-identity"><span className="gh-d-mark">D</span><span><b>DHARM AI</b><small>INTELLIGENCE CORE</small></span></div>
          <div className="gh-app-controls"><span className="gh-online"><i/> {status}</span><button onClick={startNewChat} aria-label="New chat">＋</button><a href="/dharm/workspace" aria-label="Workspace">▱</a></div>
        </header>
        <nav className="gh-desktop-sidebar" aria-label="Main navigation">
          <a href="/dharm/">⌂<small>Home</small></a><a href="#gh-chat" className="active">▤<small>Chat</small></a><a href="/dharm/experience">🪐<small>Galaxy</small></a><a href="/dharm/workspace">▱<small>Workspace</small></a><a href="#gh-capabilities">▦<small>Tools</small></a><a href="#gh-capabilities">▤<small>Memory</small></a><a href="#gh-capabilities">⚙<small>Settings</small></a>
        </nav>
        <nav className="gh-app-pills"><button className={agentMode?"active":""} onClick={()=>setAgentMode(v=>!v)}>✦ Agent mode: {agentMode?"On":"Off"}</button><a href="/dharm/experience">🪐 Galaxy Center</a><a href="/dharm/workspace">▱ Workspace</a><button onClick={startNewChat}>New chat</button></nav>
        <div className="gh-welcome"><h1>✨ Welcome to DHARM AI ✨</h1><p>ORION AI Galaxy Interface</p></div>
        <SpiralGalaxy />
        <div className="gh-system-tags"><span>🔵 DHARM AI CORE</span><span>🔹 AGENT</span><span>🩵 RESEARCH</span><span>🟣 WORKSPACE</span><span>🟢 VOICE</span></div>
        <div className="gh-quick-actions">{ACTIONS.map(([icon,title])=><button key={title} onClick={()=>runAction(title)}><span>{icon}</span>{title}</button>)}</div>

        <section className="gh-chat" id="gh-chat">
          <header className="gh-chat-heading"><span className="gh-chat-spark">✦</span><span><b>Talk to DHARM AI</b><small>{agentMode?"AGENT MODE ACTIVE":"CHAT MODE"}</small></span><div className="gh-chat-modes"><button className={!agentMode?"selected":""} onClick={()=>setAgentMode(false)}>CHAT</button><button className={agentMode?"selected":""} onClick={()=>setAgentMode(true)}>AGENT</button></div></header>
          <div className="gh-messages" ref={messagePaneRef} aria-live="polite">
            {messages.length===0 ? <div className="gh-empty"><span>Ask anything in Hindi / Hinglish...</span><small>Research · Create · Analyze · Learn</small></div> : messages.map((m,i)=><article key={i} className={"gh-message "+m.role}><b>{m.role==="user"?"YOU":"DHARM AI"}</b>{m.content ? <MarkdownMessage content={m.content}/> : <p>{busy && i===messages.length-1?"Thinking…":""}</p>}</article>)}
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
