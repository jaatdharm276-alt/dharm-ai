"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import MarkdownMessage from "./experience/markdown-message";
import { getDharmAssistantDelta } from "../../lib/dharm-stream-events.mjs";
import "./galaxy-home.css";

const STORAGE_KEY = "dharm-ai:conversations:v2";
const LEGACY_KEY = "dharm-ai:chat-history:v1";
const PROJECTS_KEY = "dharm-ai:projects:v1";
const makeId = () => (globalThis.crypto?.randomUUID?.() || "chat-" + Date.now() + "-" + Math.random().toString(36).slice(2));

function readStored(key, fallback) {
  try { const value = JSON.parse(localStorage.getItem(key) || "null"); return value ?? fallback; } catch { return fallback; }
}

export default function DharmGalaxyHome() {
  const [chats, setChats] = useState([]);
  const [activeId, setActiveId] = useState(null);
  const [projects, setProjects] = useState([]);
  const [input, setInput] = useState("");
  const [agentMode, setAgentMode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Ready");
  const [error, setError] = useState("");
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const [ready, setReady] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [chatMenuOpen, setChatMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [dialog, setDialog] = useState("");
  const [dialogQuery, setDialogQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [capabilities, setCapabilities] = useState(null);
  const recognitionRef = useRef(null);
  const readerRef = useRef(null);
  const messagePaneRef = useRef(null);
  const stickToBottom = useRef(true);
  const textareaRef = useRef(null);

  useEffect(() => {
    let saved = readStored(STORAGE_KEY, null);
    if (!Array.isArray(saved)) {
      const legacy = readStored(LEGACY_KEY, []);
      saved = Array.isArray(legacy) && legacy.length ? [{ id: makeId(), title: "पुरानी बातचीत", messages: legacy, updatedAt: Date.now(), pinned: false, archived: false, projectId: null }] : [];
    }
    const validChats = saved.filter(c => c && typeof c.id === "string" && Array.isArray(c.messages)).slice(0, 100);
    setChats(validChats);
    setActiveId(validChats.find(c => !c.archived)?.id || null);
    setProjects(readStored(PROJECTS_KEY, []));
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(chats.slice(0, 100)));
      localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects));
      const active = chats.find(c => c.id === activeId);
      localStorage.setItem(LEGACY_KEY, JSON.stringify(active?.messages || []));
    } catch { setNotice("इस browser में chat history save नहीं हो पाई। Storage space जाँचें।"); }
  }, [chats, projects, activeId, ready]);

  const activeChat = chats.find(c => c.id === activeId) || null;
  const messages = activeChat?.messages || [];

  const updateActiveChat = useCallback((updater) => {
    setChats(old => old.map(chat => chat.id === activeId
      ? { ...chat, ...updater(chat), updatedAt: Date.now() }
      : chat));
  }, [activeId]);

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

  function createNewChat() {
    if (busy) readerRef.current?.cancel?.().catch?.(() => {});
    const id = makeId();
    setChats(old => [{ id, title: "नई बातचीत", messages: [], updatedAt: Date.now(), pinned: false, archived: false, projectId: null }, ...old]);
    setActiveId(id);
    setInput(""); setError(""); setNotice(""); setBusy(false); setStatus("Ready");
    setDrawerOpen(false); setChatMenuOpen(false); setSearchOpen(false);
    stickToBottom.current = true;
  }

  function selectChat(id) {
    if (busy) readerRef.current?.cancel?.().catch?.(() => {});
    setActiveId(id); setDrawerOpen(false); setChatMenuOpen(false); setSearchOpen(false);
    setError(""); setBusy(false); stickToBottom.current = true;
  }

  const sendMessage = useCallback(async (raw = input, forcedAgent = agentMode) => {
    const message = String(raw || "").trim();
    if (!message || busy) return;
    let chatId = activeId;
    if (!chatId) {
      chatId = makeId();
      setActiveId(chatId);
      setChats(old => [{ id: chatId, title: message.slice(0, 48), messages: [], updatedAt: Date.now(), pinned: false, archived: false, projectId: null }, ...old]);
    }
    const chat = chats.find(c => c.id === chatId);
    const prior = (chat?.messages || []).slice(-20).map(({ role, content }) => ({ role, content }));
    const initial = [...(chat?.messages || []), { role: "user", content: message }, { role: "assistant", content: "" }];
    setChats(old => {
      const exists = old.some(c => c.id === chatId);
      const next = exists
        ? old.map(c => c.id === chatId ? { ...c, title: c.messages.length ? c.title : message.slice(0, 48), messages: initial, updatedAt: Date.now() } : c)
        : [{ id: chatId, title: message.slice(0, 48), messages: initial, updatedAt: Date.now(), pinned: false, archived: false, projectId: null }, ...old];
      return next;
    });
    setInput(""); setError(""); setNotice(""); setBusy(true);
    setStatus(forcedAgent ? "Agent is working" : "Thinking");
    stickToBottom.current = true;
    try {
      const response = await fetch(forcedAgent ? "/api/dharm/agent" : "/api/dharm/chat", {
        method: "POST", headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: JSON.stringify({ message, messages: prior, taskMode: forcedAgent ? "agent" : "chat" }), cache: "no-store",
      });
      if (!response.ok) throw new Error("अभी जवाब प्राप्त नहीं हो पाया। कृपया थोड़ी देर बाद दोबारा प्रयास करें।");
      if (!response.body) throw new Error("Streaming response उपलब्ध नहीं है।");
      const reader = response.body.getReader(); readerRef.current = reader;
      const decoder = new TextDecoder(); let buffer = ""; let full = "";
      const append = delta => {
        full += delta;
        setChats(old => old.map(c => c.id === chatId ? { ...c, messages: c.messages.map((m, i) => i === c.messages.length - 1 ? { ...m, content: m.content + delta } : m), updatedAt: Date.now() } : c));
      };
      const parseFrames = chunk => {
        buffer += chunk;
        const frames = buffer.split("\n\n"); buffer = frames.pop() || "";
        for (const frame of frames) {
          const line = frame.split("\n").find(x => x.startsWith("data:"));
          if (!line) continue;
          const data = line.slice(5).trim();
          if (!data || data === "[DONE]") continue;
          try { const delta = getDharmAssistantDelta(JSON.parse(data)); if (delta) append(delta); } catch {}
        }
      };
      while (true) { const { value, done } = await reader.read(); if (done) break; parseFrames(decoder.decode(value, { stream: true })); }
      parseFrames(decoder.decode() + "\n\n");
      if (!full.trim()) append("इस बार उपयोगी जवाब प्राप्त नहीं हुआ। कृपया दोबारा प्रयास करें।");
      if (speakReplies && full && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(full.slice(0, 3500));
        utterance.lang = navigator.language || "hi-IN";
        window.speechSynthesis.speak(utterance);
      }
      setStatus("Ready");
    } catch (cause) {
      setError(cause?.message || "Request पूरा नहीं हो पाया। कृपया दोबारा प्रयास करें।");
      setChats(old => old.map(c => c.id === chatId ? { ...c, messages: c.messages.map((m, i) => i === c.messages.length - 1 && !m.content ? { ...m, content: "माफ़ कीजिए, अभी जवाब प्राप्त नहीं हो पाया। कृपया थोड़ी देर बाद दोबारा प्रयास करें।" } : m) } : c));
      setStatus("Connection issue");
    } finally { setBusy(false); readerRef.current = null; textareaRef.current?.focus(); }
  }, [input, agentMode, busy, activeId, chats, speakReplies]);

  function toggleMic() {
    if (!recognitionRef.current) { setError("इस browser में voice input उपलब्ध नहीं है। आप typing कर सकते हैं।"); return; }
    if (listening) recognitionRef.current.stop();
    else { setError(""); try { recognitionRef.current.start(); setListening(true); } catch { setError("Microphone शुरू नहीं हो पाया। कृपया permission जाँचें।"); } }
  }

  async function shareChat() {
    const url = window.location.origin + "/dharm/";
    const transcript = (activeChat?.messages || []).map(m => (m.role === "user" ? "You: " : "DHARM AI: ") + m.content).join("\\n\\n");
    const text = (activeChat?.title || "DHARM AI chat") + "\\n\\n" + transcript;
    try {
      if (navigator.share) await navigator.share({ title: activeChat?.title || "DHARM AI chat", text, url });
      else { await navigator.clipboard.writeText(text + "\\n\\n" + url); setNotice("Chat conversation copy हो गई।"); }
    } catch (error) { if (error?.name !== "AbortError") setNotice("Share उपलब्ध नहीं हुआ। Link copy करने के लिए browser permission जाँचें।"); }
    setChatMenuOpen(false);
  }

  function togglePin() {
    if (!activeChat) return;
    updateActiveChat(c => ({ pinned: !c.pinned }));
    setNotice(activeChat.pinned ? "Chat unpinned." : "Chat pinned.");
    setChatMenuOpen(false);
  }

  function archiveChat() {
    if (!activeChat) return;
    updateActiveChat(() => ({ archived: true }));
    setActiveId(null); setChatMenuOpen(false); setNotice("Chat archive हो गई। Sidebar में Archived filter से मिलेगी।");
  }

  function deleteChat() {
    if (!activeChat || !window.confirm("इस बातचीत को permanently delete करें?")) return;
    setChats(old => old.filter(c => c.id !== activeId));
    setActiveId(null); setChatMenuOpen(false); setNotice("Chat delete हो गई।");
  }

  function createProject() {
    const name = window.prompt("Project का नाम लिखें:");
    if (!name?.trim()) return;
    const project = { id: makeId(), name: name.trim().slice(0, 60), createdAt: Date.now() };
    setProjects(old => [project, ...old]);
    setNotice("Project बनाया गया। अब chat menu से Add to project चुनें।");
    setDialog(""); setDrawerOpen(false);
  }

  function addToProject() {
    if (!activeChat) return;
    if (!projects.length) { setNotice("पहले sidebar से एक Project बनाएँ।"); setChatMenuOpen(false); return; }
    const selected = window.prompt("Project चुनें: " + projects.map((p, i) => (i + 1) + ". " + p.name).join(" | "));
    const project = projects[Number(selected) - 1];
    if (!project) { setNotice("Valid project number नहीं चुना गया।"); return; }
    updateActiveChat(() => ({ projectId: project.id, archived: false }));
    setNotice("Chat project में जोड़ दी गई।"); setChatMenuOpen(false);
  }

  async function openExplore() {
    setDialog("explore"); setDrawerOpen(false);
    if (capabilities) return;
    try { const response = await fetch("/api/dharm/capabilities", { cache: "no-store" }); const data = await response.json(); if (!response.ok) throw new Error(data.error || "Capabilities unavailable"); setCapabilities(data); }
    catch { setCapabilities({ error: "Capabilities अभी load नहीं हो सकीं।" }); }
  }

  const visibleChats = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return chats.filter(c => searchOpen ? (!q || c.title.toLowerCase().includes(q) || c.messages.some(m => m.content.toLowerCase().includes(q))) : !c.archived)
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
  }, [chats, searchOpen, searchQuery]);

  const foundMessages = messages.map((m, i) => ({ ...m, index: i })).filter(m => dialogQuery.trim() && m.content.toLowerCase().includes(dialogQuery.toLowerCase()));

  return (
    <main className="dharm-chat-app">
      <header className="dc-header">
        <button type="button" className="dc-header-icon" aria-label="Open sidebar" onClick={() => setDrawerOpen(true)}>☰</button>
        <a className="dc-brand" href="/dharm/" aria-label="DHARM AI home"><span className="dc-brand-mark">D</span><span>DHARM AI</span></a>
        <div className="dc-header-actions">
          <span className="dc-status" aria-live="polite">{busy ? status : "Online"}</span>
          <button type="button" className="dc-new-chat" onClick={createNewChat}>＋ <span>New chat</span></button>
          <button type="button" className="dc-header-icon dc-chat-menu-trigger" aria-label="Chat options" onClick={() => setChatMenuOpen(v => !v)}>⋯</button>
        </div>
      </header>

      {drawerOpen && <div className="dc-drawer-backdrop" onClick={() => setDrawerOpen(false)} />}
      <aside className={"dc-drawer " + (drawerOpen ? "open" : "")} aria-label="Main navigation" aria-hidden={!drawerOpen}>
        <div className="dc-drawer-top"><b>DHARM AI</b><button type="button" aria-label="Close sidebar" onClick={() => setDrawerOpen(false)}>×</button></div>
        <button type="button" className="dc-nav-item" onClick={createNewChat}>✎ <span>New chat</span></button>
        <button type="button" className="dc-nav-item" onClick={() => { setSearchOpen(v => !v); setSearchQuery(""); }}>⌕ <span>Search chats</span></button>
        {searchOpen && <input className="dc-search-input" autoFocus value={searchQuery} onChange={e => setSearchQuery(e.target.value)} placeholder="बातचीत खोजें…" aria-label="Search conversations" />}
        <button type="button" className="dc-nav-item" onClick={() => { setDialog("images"); setDrawerOpen(false); }}>▧ <span>Images</span><small>Beta</small></button>
        <a className="dc-nav-item" href="/dharm/workspace">▤ <span>Library</span></a>
        <button type="button" className="dc-nav-item" onClick={() => { setDialog("customize"); setDrawerOpen(false); }}>☷ <span>Customize</span></button>
        <button type="button" className="dc-nav-item" onClick={() => { setDialog("projects"); setDrawerOpen(false); }}>▱ <span>Projects</span></button>
        <button type="button" className="dc-nav-item" onClick={() => { setDialog("remote"); setDrawerOpen(false); }}>▣ <span>Remote</span><small>Not enabled</small></button>
        <button type="button" className="dc-nav-item" onClick={openExplore}>◇ <span>Explore</span></button>
        <div className="dc-drawer-divider" />
        <div className="dc-history-heading">{searchOpen ? "Search results" : "Recent chats"}</div>
        <div className="dc-history-list">
          {visibleChats.map(chat => <button key={chat.id} type="button" className={"dc-history-item " + (chat.id === activeId ? "selected" : "")} onClick={() => selectChat(chat.id)}><span>{chat.pinned ? "📌 " : ""}{chat.title || "नई बातचीत"}</span></button>)}
          {!visibleChats.length && <p className="dc-empty-history">अभी कोई बातचीत नहीं है।</p>}
        </div>
        <div className="dc-drawer-bottom"><span className="dc-account-mark">D</span><span><b>DHARM AI</b><small>Powered by Dharm AI</small></span></div>
      </aside>

      {chatMenuOpen && <><button className="dc-menu-backdrop" aria-label="Close chat options" onClick={() => setChatMenuOpen(false)} /><div className="dc-chat-menu" role="menu">
        <b>{activeChat?.title || "DHARM AI chat"}</b>
        <button role="menuitem" onClick={shareChat}>♧ <span>Share</span></button>
        <button role="menuitem" onClick={togglePin}>{activeChat?.pinned ? "⌑" : "⌖"} <span>{activeChat?.pinned ? "Unpin" : "Pin"}</span></button>
        <button role="menuitem" onClick={addToProject}>▱ <span>Add to project</span></button>\n        <button role="menuitem" disabled title="Secure chat locking is not available yet">♙ <span>Lock chat · unavailable</span></button>
        <a role="menuitem" href="/dharm/workspace">♧ <span>Uploaded files</span></a>
        <button role="menuitem" onClick={() => { setDialog("find"); setDialogQuery(""); setChatMenuOpen(false); }}>⌕ <span>Find in chat</span></button>
        <button role="menuitem" onClick={() => { setNotice("Install DHARM AI: browser menu → Add to Home screen."); setChatMenuOpen(false); }}>⌂ <span>Add to home</span></button>
        <button role="menuitem" onClick={archiveChat}>▣ <span>Archive</span></button>
        <button role="menuitem" className="danger" onClick={deleteChat}>♲ <span>Delete</span></button>
      </div></>}

      <section className={"dc-main " + (messages.length ? "has-messages" : "is-empty")}>
        <div className="dc-messages" ref={messagePaneRef} aria-live="polite">
          {messages.length === 0 ? <div className="dc-welcome"><div className="dc-welcome-mark">D</div><h1>नमस्ते! मैं DHARM AI हूँ।</h1><p>आज मैं आपकी किस तरह मदद कर सकता हूँ?</p></div> :
            messages.map((m, i) => <article key={i} className={"dc-message " + m.role}>
              {m.role === "assistant" && <div className="dc-assistant-label"><span className="dc-mini-mark">D</span><b>DHARM AI</b></div>}
              {m.role === "user" ? <div className="dc-user-content">{m.content}</div> : <div className="dc-assistant-content">{m.content ? <MarkdownMessage content={m.content} /> : <span className="dc-thinking">सोच रहा हूँ…</span>}</div>}
            </article>)}
        </div>
        <div className="dc-compose-area">
          {notice && <div className="dc-notice" role="status"><span>{notice}</span><button type="button" onClick={() => setNotice("")} aria-label="Dismiss">×</button></div>}
          {error && <p className="dc-error" role="alert">{error}</p>}
          <form className="dc-composer" onSubmit={e => { e.preventDefault(); sendMessage(); }}>
            <textarea ref={textareaRef} value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMessage(); } }} placeholder="DHARM AI से कुछ भी पूछें" aria-label="Message DHARM AI" rows={1} maxLength={12000} disabled={busy} />
            <button type="button" className={"dc-icon-button dc-mic " + (listening ? "listening" : "")} onClick={toggleMic} aria-label="Voice input" disabled={!voiceSupported || busy}>🎙</button>
            <button type="submit" className="dc-send" disabled={busy || !input.trim()} aria-label="Send message">{busy ? "…" : "↑"}</button>
          </form>
          <div className="dc-composer-footer">
            <div className="dc-mode-switch" role="group" aria-label="Response mode"><button type="button" className={!agentMode ? "active" : ""} onClick={() => setAgentMode(false)}>Chat</button><button type="button" className={agentMode ? "active" : ""} onClick={() => setAgentMode(true)}>Agent</button></div>
            <label className="dc-read-aloud"><input type="checkbox" checked={speakReplies} onChange={e => setSpeakReplies(e.target.checked)} /> Read replies aloud</label>
            <span className="dc-hint">Enter to send · Shift + Enter for new line</span>
          </div>
        </div>
      </section>
      <footer className="dc-footer">Powered by Dharm AI</footer>

      {dialog && <div className="dc-dialog-backdrop" onClick={() => setDialog("")}><section className="dc-dialog" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
        <div className="dc-dialog-head"><h2>{dialog === "find" ? "Find in chat" : dialog === "projects" ? "Projects" : dialog === "explore" ? "Explore DHARM AI" : dialog === "customize" ? "Customize" : dialog === "remote" ? "Remote" : "Images"}</h2><button type="button" onClick={() => setDialog("")} aria-label="Close">×</button></div>
        {dialog === "find" && <><input className="dc-dialog-input" autoFocus value={dialogQuery} onChange={e => setDialogQuery(e.target.value)} placeholder="इस बातचीत में खोजें…" />{dialogQuery && <div className="dc-find-results">{foundMessages.map(m => <button key={m.index} onClick={() => { setDialog(""); messagePaneRef.current?.querySelectorAll(".dc-message")[m.index]?.scrollIntoView({ behavior: "smooth", block: "center" }); }}><b>{m.role === "user" ? "You" : "DHARM AI"}</b><span>{m.content.slice(0, 220)}</span></button>)}{!foundMessages.length && <p>कोई matching message नहीं मिला।</p>}</div>}</>}
        {dialog === "projects" && <><p>अपनी बातचीत को projects में व्यवस्थित करें।</p><button className="dc-primary-button" onClick={createProject}>＋ Create project</button><div className="dc-project-list">{projects.map(p => <div key={p.id}><b>▱ {p.name}</b><span>{chats.filter(c => c.projectId === p.id).length} chats</span></div>)}</div></>}
        {dialog === "customize" && <><p>DHARM AI की response preferences.</p><label className="dc-setting-row"><span>Read replies aloud</span><input type="checkbox" checked={speakReplies} onChange={e => setSpeakReplies(e.target.checked)} /></label><label className="dc-setting-row"><span>Default mode</span><select value={agentMode ? "agent" : "chat"} onChange={e => setAgentMode(e.target.value === "agent")}><option value="chat">Chat</option><option value="agent">Agent</option></select></label><p className="dc-dialog-note">Appearance: clean light theme. Chat history इस browser में local रूप से save होती है।</p></>}
        {dialog === "explore" && <>{!capabilities ? <p>Capabilities लोड हो रही हैं…</p> : capabilities.error ? <p>{capabilities.error}</p> : <><p>Server से मिली वास्तविक capability registry.</p><div className="dc-capability-list">{Object.entries(capabilities.capabilities || {}).map(([key, value]) => <div key={key}><b>{key.replaceAll("_", " ")}</b><span className={value.status === "enabled" ? "enabled" : "disabled"}>{value.status || "unknown"}</span><small>{value.description || value.reason || ""}</small></div>)}</div>{(capabilities.limitations || []).map((item, i) => <p className="dc-dialog-note" key={i}>• {item}</p>)}</>}</>}
        {dialog === "remote" && <><p>Remote computer control अभी server-side security isolation और owner configuration के कारण enabled नहीं है।</p><span className="dc-status-pill">Not enabled</span></>}
        {dialog === "images" && <><p>Image generation interface अभी इस clean chat release में enabled नहीं है। इसे quota और provider verification के बाद जोड़ा जाएगा।</p><span className="dc-status-pill">Coming soon</span></>}
      </section></div>}
    </main>
  );
}
