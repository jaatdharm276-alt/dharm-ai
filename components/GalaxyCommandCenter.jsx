"use client";

import { useEffect, useState } from "react";
import "./galaxy-command-center.css";

const actions = [
  ["📰", "Current News"],
  ["🕒", "India Time"],
  ["📖", "Bhagavad Gita"],
  ["🌐", "Live Search"],
  ["🖼️", "Image (Soon)"],
  ["</>", "Code"],
  ["📊", "Analyze"],
  ["📋", "Plan"],
];

const navigation = [
  ["⌂", "Home"],
  ["☏", "Chat"],
  ["🤖", "Agent Mode"],
  ["⚒", "Tools"],
  ["▱", "Workspace"],
  ["⌕", "Research"],
  ["🧠", "Memory"],
  ["⚙", "Settings"],
  ["?", "Help"],
];

const quickActions = [
  ["📄", "Summarize"],
  ["💡", "Explain"],
  ["🔎", "Research"],
  ["✨", "Generate"],
];

export default function GalaxyCommandCenter() {
  const [time, setTime] = useState("");
  const [date, setDate] = useState("");
  const [message, setMessage] = useState("");
  const [messages, setMessages] = useState([]);
  const [active, setActive] = useState("Home");

  useEffect(() => {
    const update = () => {
      const now = new Date();
      setTime(
        new Intl.DateTimeFormat("en-IN", {
          timeZone: "Asia/Kolkata",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        }).format(now)
      );
      setDate(
        new Intl.DateTimeFormat("en-IN", {
          timeZone: "Asia/Kolkata",
          day: "2-digit",
          month: "short",
          year: "numeric",
        }).format(now)
      );
    };

    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, []);

  function sendMessage(text = message) {
    const value = text.trim();
    if (!value) return;

    setMessages((old) => [...old, value]);
    setMessage("");
  }

  function chooseAction(name) {
    const prompts = {
      "Current News": "भारत और दुनिया की ताज़ा खबरें बताओ।",
      "India Time": "भारत का वर्तमान समय और तारीख बताओ।",
      "Bhagavad Gita": "भगवद्गीता का एक श्लोक और उसका अर्थ बताओ।",
      "Live Search": "मुझे इस विषय पर वेब रिसर्च करनी है: ",
      Code: "मुझे इस प्रोजेक्ट के लिए कोड बनाने में मदद करो।",
      Analyze: "मेरे डेटा का विश्लेषण करो।",
      Plan: "मेरे लिए एक विस्तृत योजना बनाओ।",
    };

    if (name === "Image (Soon)") return;
    setMessage(prompts[name] || name);
    setActive("Chat");
  }

  return (
    <main className="galaxy-app">
      <div className="galaxy-stars" />

      <header className="galaxy-header">
        <div className="brand dharm-brand">
          <span className="infinity">∞</span>
          <div>
            <h1>DHARM AI</h1>
            <p>The Next-Gen AGI Platform</p>
            <small>ज्ञान · विज्ञान · धर्म · मानवता</small>
          </div>
        </div>

        <div className="om-symbol">ॐ</div>

        <div className="brand orion-brand">
          <span className="orion-star">✦</span>
          <div>
            <h1>ORION AI</h1>
            <p>Your Intelligent Companion</p>
            <small>Powered by Dharm AI</small>
          </div>
        </div>

        <div className="india-clock">
          🇮🇳 {date} | {time} IST
        </div>
      </header>

      <div className="command-layout">
        <aside className="left-nav">
          {navigation.map(([icon, name]) => (
            <button
              key={name}
              className={active === name ? "nav-active" : ""}
              onClick={() => setActive(name)}
            >
              <span>{icon}</span>{name}
            </button>
          ))}
          <button className="upgrade">👑 Upgrade to Pro</button>
        </aside>

        <section className="main-console">
          <div className="console-heading">
            <div className="meditation-avatar">🧘</div>
            <div>
              <h2>✨ Welcome to DHARM AI ✨</h2>
              <p>Ask anything in Hindi / Hinglish...</p>
            </div>
            <div className="console-controls">
              <button aria-label="History">◷</button>
              <button aria-label="Share">♧</button>
              <button aria-label="Fullscreen">⛶</button>
              <button aria-label="More">⋮</button>
            </div>
          </div>

          <div className="welcome-message">
            <span>✦</span>
            <div>
              <strong>नमस्ते! मैं हूँ DHARM AI ✨</strong>
              <p>आपका सवाल पूछिए... मैं हर संभव मदद करूँगा!</p>
            </div>
          </div>

          <div className="quick-grid">
            {actions.map(([icon, name]) => (
              <button
                key={name}
                onClick={() => chooseAction(name)}
                disabled={name === "Image (Soon)"}
              >
                <span>{icon}</span>{name}
              </button>
            ))}
          </div>

          <section className="chat-history" aria-live="polite">
            {messages.map((item, index) => (
              <div className="user-message" key={index}>
                <span>YOU</span>
                <p>{item}</p>
              </div>
            ))}
          </section>

          <form
            className="message-composer"
            onSubmit={(event) => {
              event.preventDefault();
              sendMessage();
            }}
          >
            <span>✨</span>
            <input
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              placeholder="Type your message here..."
              aria-label="Message"
            />
            <button type="button" className="mic-button" aria-label="Voice">
              🎙
            </button>
            <button type="submit" className="send-button" aria-label="Send">
              ➤
            </button>
          </form>

          <div className="powered">→ Powered by Dharm AI ←</div>
        </section>

        <aside className="right-panel">
          <section className="glass-card">
            <h3>🟢 Real-Time Info</h3>
            <p>◷ India Time: {time}</p>
            <p>▦ Date: {date}</p>
            <p>☀ Weather: Connect live weather API</p>
            <p>▤ News: Connect news service</p>
          </section>

          <section className="glass-card">
            <h3>⚡ Quick Actions</h3>
            {quickActions.map(([icon, name]) => (
              <button key={name} onClick={() => chooseAction(name)}>
                {icon} {name}
              </button>
            ))}
          </section>

          <section className="universe-card">
            <h3>Explore the Universe</h3>
            <p>with DHARM AI</p>
            <div className="mini-galaxy">🪐 ✨ 🌌</div>
            <button onClick={() => setActive("Galaxy")}>
              Start Journey →
            </button>
          </section>
        </aside>
      </div>

      <footer className="galaxy-footer">
        <section className="footer-card">
          <h3>Our Intelligence Stack</h3>
          <p>✅ LLM + JEPA</p>
          <p>✅ Multi-Modal AI</p>
          <p>✅ RAG & Vector Search</p>
          <p>✅ Agentic AI</p>
        </section>

        <section className="footer-card vision-card">
          <h3>Our Vision</h3>
          <div>◉</div>
          <strong>AGI for a Better Tomorrow</strong>
        </section>

        <section className="footer-center">
          <h2>Dharm AI · Orion AI · Orion OS</h2>
          <p>Build · Explore · Innovate</p>
        </section>

        <section className="footer-card social-card">
          <h3>Stay Connected</h3>
          <p>GitHub · Discord · YouTube · Telegram</p>
        </section>

        <section className="footer-card sanskrit-card">
          <h3>सर्वे भवन्तु सुखिनः</h3>
          <p>सर्वे सन्तु निरामयाः ॥</p>
          <div>🪷</div>
        </section>
      </footer>

      <div className="creator-credit">
        Powered by <strong>Dharm AI</strong>
        <span>Creator: Dharmraj jat</span>
      </div>
    </main>
  );
}
