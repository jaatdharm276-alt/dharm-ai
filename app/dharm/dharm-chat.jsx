"use client";

import { useRef, useState } from "react";

const STARTER_PROMPTS = [
  "Explain a difficult topic simply",
  "Help me plan a project",
  "Review and debug my code",
  "Research a topic and separate facts from assumptions",
];

function readSseData(buffer, onText) {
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
  const [error, setError] = useState("");
  const abortRef = useRef(null);
  const bottomRef = useRef(null);

  async function sendMessage(value = input) {
    const message = value.trim();
    if (!message || busy) return;
    const history = messages.slice(-20).map(({ role, content }) => ({ role, content }));
    setMessages((current) => [...current, { role: "user", content: message }, { role: "assistant", content: "" }]);
    setInput("");
    setError("");
    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch("/api/dharm/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
        body: JSON.stringify({ message, messages: history, taskMode: "chat" }),
        signal: controller.signal,
        cache: "no-store",
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error || "DHARM AI could not accept this request. Please try again.");
      }
      if (!response.body) throw new Error("The chat stream is unavailable. Please retry.");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        buffer = readSseData(buffer, (delta) => {
          setMessages((current) => {
            const next = [...current];
            const last = next[next.length - 1];
            if (last?.role === "assistant") next[next.length - 1] = { ...last, content: last.content + delta };
            return next;
          });
        });
      }
      buffer += decoder.decode();
      readSseData(buffer + "\n\n", (delta) => {
        setMessages((current) => {
          const next = [...current];
          const last = next[next.length - 1];
          if (last?.role === "assistant") next[next.length - 1] = { ...last, content: last.content + delta };
          return next;
        });
      });
    } catch (cause) {
      if (cause?.name !== "AbortError") {
        setError(cause?.message || "Something went wrong. Please try again.");
        setMessages((current) => current.map((item, index) =>
          index === current.length - 1 && item.role === "assistant" && !item.content
            ? { ...item, content: "I could not complete that response. Please try again." }
            : item
        ));
      }
    } finally {
      setBusy(false);
      abortRef.current = null;
      bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    }
  }

  function startNewChat() {
    if (busy) abortRef.current?.abort();
    setMessages([]);
    setInput("");
    setError("");
    setBusy(false);
  }

  return (
    <main className="dharm-shell">
      <header className="dharm-header">
        <a className="dharm-brand" href="/dharm" aria-label="DHARM AI home">
          <span className="dharm-mark">D</span>
          <span><strong>DHARM AI</strong><small>Independent AI Platform</small></span>
        </a>
        <nav className="dharm-nav" aria-label="Main navigation">
          <a href="/">ORION AI</a>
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
                  <p>{item.content || (busy ? "Thinking…" : "")}</p>
                </div>
              </article>
            ))}
            <div ref={bottomRef} />
          </div>
        )}
      </section>

      <footer className="dharm-composer-wrap">
        {error ? <p className="dharm-error" role="alert">{error}</p> : null}
        <form className="dharm-composer" onSubmit={(event) => { event.preventDefault(); sendMessage(); }}>
          <textarea
            value={input}
            onChange={(event) => setInput(event.target.value)}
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
            <span>Enter to send · Shift + Enter for a new line</span>
            <button type="submit" disabled={busy || !input.trim()} aria-label="Send message">{busy ? "…" : "↑"}</button>
          </div>
        </form>
        <p className="dharm-disclaimer">DHARM AI can make mistakes. Verify important information.</p>
        <p className="dharm-credit">DHARM AI · Built by Dharmraj Jat</p>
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
        .dharm-content { width:min(850px,100%); margin:0 auto; padding:32px 22px 150px; flex:1; }
        .dharm-welcome { min-height:58vh; display:flex; flex-direction:column; align-items:center; justify-content:center; text-align:center; }
        .dharm-orbit { width:58px; height:58px; border-radius:20px; display:grid; place-items:center; background:#eaf5f0; color:#167456; font-size:30px; margin-bottom:22px; }
        .dharm-eyebrow { font-size:10px; letter-spacing:2.5px; font-weight:800; color:#16805d; }
        .dharm-welcome h1 { margin:8px 0 10px; font-size:clamp(30px,5vw,46px); letter-spacing:-1.8px; }
        .dharm-subtitle { max-width:530px; color:#728078; line-height:1.7; font-size:15px; }
        .dharm-starters { width:min(620px,100%); display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; margin-top:28px; }
        .dharm-starters button { display:flex; align-items:center; justify-content:space-between; gap:12px; text-align:left; min-height:58px; border:1px solid #e5ece8; background:#fff; border-radius:15px; padding:13px 15px; color:#3d5148; font-size:13px; cursor:pointer; }
        .dharm-starters button:hover { border-color:#9fc9b7; background:#f8fcfa; }
        .dharm-thread { padding:20px 0; }
        .dharm-message { display:flex; gap:15px; padding:22px 0; border-bottom:1px solid #f0f3f1; }
        .dharm-avatar { flex:0 0 34px; height:34px; display:grid; place-items:center; border-radius:12px; background:#eaf5f0; color:#176b54; font-size:11px; font-weight:800; }
        .dharm-message.user .dharm-avatar { background:#f0f2f1; color:#59645e; }
        .dharm-message-body { min-width:0; flex:1; }
        .dharm-message-body strong { display:block; font-size:13px; margin:2px 0 9px; }
        .dharm-message-body p { white-space:pre-wrap; overflow-wrap:anywhere; margin:0; color:#34423b; line-height:1.75; font-size:15px; }
        .dharm-composer-wrap { position:sticky; bottom:0; width:min(850px,100%); margin:0 auto; padding:14px 22px 18px; background:linear-gradient(180deg,#ffffff00,#fff 18%); }
        .dharm-composer { border:1px solid #dfe8e3; border-radius:20px; padding:13px 14px 10px; box-shadow:0 8px 35px #203b2b0c; background:#fff; }
        .dharm-composer textarea { display:block; width:100%; resize:vertical; border:0; outline:0; font:inherit; font-size:15px; line-height:1.6; color:#1c2a23; min-height:50px; max-height:180px; background:transparent; }
        .dharm-composer textarea::placeholder { color:#9aa69f; }
        .dharm-composer-bottom { display:flex; align-items:center; justify-content:space-between; gap:12px; color:#9aa69f; font-size:11px; }
        .dharm-composer-bottom button { width:38px; height:38px; border:0; border-radius:13px; background:#176b54; color:white; font-size:24px; cursor:pointer; }
        .dharm-composer-bottom button:disabled { opacity:.4; cursor:not-allowed; }
        .dharm-disclaimer,.dharm-credit { text-align:center; color:#98a39d; font-size:10px; margin:9px 0 0; }
        .dharm-credit { letter-spacing:.5px; color:#718078; }
        .dharm-error { color:#b42318; font-size:12px; text-align:center; }
        @media(max-width:560px) { .dharm-header { height:66px; } .dharm-brand small { display:none; } .dharm-nav { gap:10px; } .dharm-starters { grid-template-columns:1fr; } .dharm-content { padding-inline:16px; } .dharm-composer-wrap { padding-inline:14px; } .dharm-welcome { min-height:52vh; } }
      `}</style>
    </main>
  );
}
