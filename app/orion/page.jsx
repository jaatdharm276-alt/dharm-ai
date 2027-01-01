"use client";

import OrionMemoryPanel from "../orion-memory-panel";
import { normalizeMemories } from "../../lib/orion-memory.mjs";
import { extractSources } from "../../lib/orion-sources.mjs";
import { escapeHtml } from "../../lib/orion-html.mjs";
import { formatChatTranscript } from "../../lib/orion-export.mjs";
import { mergeRecognizedSegments } from "../../lib/orion-voice.mjs";
import { shouldUseAgentMode, shouldEscalateAfterChat } from "../../lib/orion-routing.mjs";
import { consumeSseBuffer } from "../../lib/orion-sse.mjs";
import "./orion-page.css";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

async function fetchWithNetworkRetry(input, init, maxRetries = 1) {
  let attempt = 0;
  while (true) {
    try {
      return await fetch(input, init);
    } catch (error) {
      if (init?.signal?.aborted || error?.name === "AbortError") throw error;
      const isNetworkFailure = error instanceof TypeError;
      if (!isNetworkFailure || attempt >= maxRetries) throw error;
      attempt += 1;
      await new Promise((resolve, reject) => {
        const signal = init?.signal;
        const cleanup = () => signal?.removeEventListener("abort", abort);
        const timer = setTimeout(() => { cleanup(); resolve(); }, 450);
        const abort = () => {
          clearTimeout(timer);
          cleanup();
          reject(signal.reason || new DOMException("Aborted", "AbortError"));
        };
        if (signal) {
          if (signal.aborted) abort();
          else signal.addEventListener("abort", abort, { once: true });
        }
      });
    }
  }
}

const SUGGESTIONS = [
  "Bhagavad Gita ka saar batao",
  "Dharma kya hai?",
  "Hanuman ji ka mantra batao",
  "Aaj ka dharmik vichar batao",
];

const TASK_MODES = [
  {
    id: "chat",
    label: "Chat",
    icon: "✦",
  },
  {
    id: "study",
    label: "Study",
    icon: "📚",
  },
  {
    id: "work",
    label: "Work",
    icon: "⚡",
  },
  {
    id: "content",
    label: "Content",
    icon: "✎",
  },
  {
    id: "agent",
    label: "Agent",
    icon: "◉",
  },
];

const TASK_INSTRUCTIONS = {
  chat:
    "User ko naturally samjho aur clear, useful answer do.",

  study:
    "Topic ko step-by-step, simple aur educational tareeke se samjhao.",

  work:
    "Task ko practical steps mein break karo aur useful result do.",

  content:
    "Original, polished aur well-structured content create karo.",

  agent:
    "Task ko understand, plan, execute aur verify karke final result do.",
};

const HOME_ACTIONS = [
  {
    id: "business",
    icon: "💡",
    title: "Business Idea",
    description:
      "Low budget mein practical business idea explore karo.",
    prompt:
      "Mere liye ek practical low-budget business idea suggest karo aur uska step-by-step plan batao.",
  },
  {
    id: "commit",
    icon: "◈",
    title: "Commit",
    description:
      "Goal ko clear plan aur daily action mein badlo.",
    prompt:
      "Mere goal ko ek practical commitment plan mein convert karo.",
  },
];

function getText(content) {
  if (typeof content === "string") {
    return content;
  }

  if (Array.isArray(content)) {
    return content
      .map((item) => {
        if (typeof item === "string") {
          return item;
        }

        return item?.text || "";
      })
      .join("");
  }

  return content?.text || "";
}



function renderInline(value) {
  return escapeHtml(value)
    // Models sometimes emit HTML-style line breaks inside Markdown tables.
    // Convert only the escaped <br> token; all other HTML remains escaped.
    .replaceAll("&lt;br&gt;", "<br>")
    .replaceAll("&lt;br/&gt;", "<br>")
    .replaceAll("&lt;br /&gt;", "<br>")
    .replace(
      /\*\*(.*?)\*\*/g,
      "<strong>$1</strong>"
    )
    .replace(
      /\*(.*?)\*/g,
      "<em>$1</em>"
    )
    .replace(
      /`([^`]+)`/g,
      "<code>$1</code>"
    )
    .replace(
      /\[([^\]]+)\]\((https?:\/\/[^\s)]+|orion:\/\/browser\?[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'
    );
}

function formatMessage(content) {
  const source = getText(content);
  if (!source.trim()) return "";
  const lines = source.split("\n");
  const output = [];
  let inCode = false, codeLines = [], listType = null, tableRows = [];
  const closeList = () => { if (listType) output.push(listType === "ol" ? "</ol>" : "</ul>"); listType = null; };
  const closeTable = () => {
    if (!tableRows.length) return;
    const rows = tableRows.filter((row) => row.trim());
    const cells = (row) => row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());
    if (rows.length) {
      const header = cells(rows[0]);
      const bodyRows = rows.slice(1).filter((row) => !/^\|?\s*:?-{3,}/.test(row));
      output.push('<div class="response-table-wrap"><table class="response-table"><thead><tr>' + header.map((cell) => '<th>' + renderInline(cell) + '</th>').join("") + '</tr></thead><tbody>' + bodyRows.map((row) => '<tr>' + cells(row).map((cell) => '<td>' + renderInline(cell) + '</td>').join("") + '</tr>').join("") + '</tbody></table></div>');
    }
    tableRows = [];
  };
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const rawLine = lines[lineIndex];
    const line = rawLine.trim();
    if (line.startsWith(String.fromCharCode(96).repeat(3))) {
      closeList(); closeTable();
      if (inCode) { output.push('<div class="response-code-card"><div class="response-code-label">CODE</div><pre><code>' + escapeHtml(codeLines.join("\n")) + '</code></pre></div>'); codeLines = []; }
      inCode = !inCode; continue;
    }
    if (inCode) { codeLines.push(rawLine); continue; }
    if (!line) { closeList(); closeTable(); continue; }
    if (line.includes("|") && /^\|?[\s:|-]+\|?$/.test((lines[lineIndex + 1] || "").trim())) { closeList(); tableRows.push(line, lines[++lineIndex].trim()); continue; }
    if (tableRows.length && line.includes("|")) { tableRows.push(line); continue; }
    closeTable();
    if (line.startsWith("### ")) { closeList(); output.push('<h4 class="response-heading response-heading-violet">' + renderInline(line.slice(4)) + '</h4>'); continue; }
    if (line.startsWith("## ")) { closeList(); output.push('<h3 class="response-heading response-heading-blue">' + renderInline(line.slice(3)) + '</h3>'); continue; }
    if (line.startsWith("# ")) { closeList(); output.push('<h2 class="response-heading response-heading-main">' + renderInline(line.slice(2)) + '</h2>'); continue; }
    if (line.startsWith("> ")) { closeList(); output.push('<blockquote class="response-callout">' + renderInline(line.slice(2)) + '</blockquote>'); continue; }
    if (/^(---|___|\*\*\*)$/.test(line)) { closeList(); output.push('<hr class="response-divider" />'); continue; }
    const taskItem = /^[-*] \[([ xX])\] \s*(.*)$/.exec(line);
    if (taskItem) {
      if (listType !== "ul") { closeList(); output.push('<ul class="response-list response-task-list">'); listType = "ul"; }
      const checked = taskItem[1].toLowerCase() === "x";
      output.push('<li class="response-task-item"><span class="response-task-check' + (checked ? ' checked' : '') + '">' + (checked ? '✓' : '') + '</span>' + renderInline(taskItem[2]) + '</li>');
      continue;
    }
    const unordered = /^[-*]\s+/.test(line), ordered = /^\d+\.\s+/.test(line);
    if (unordered || ordered) {
      const nextType = ordered ? "ol" : "ul";
      if (listType !== nextType) { closeList(); output.push(nextType === "ol" ? '<ol class="response-list response-list-numbered">' : '<ul class="response-list">'); listType = nextType; }
      output.push('<li>' + renderInline(line.replace(ordered ? /^\d+\.\s+/ : /^[-*]\s+/, "")) + '</li>'); continue;
    }
    closeList(); output.push('<p>' + renderInline(line) + '</p>');
  }
  closeList(); closeTable();
  if (inCode && codeLines.length) output.push('<div class="response-code-card"><div class="response-code-label">CODE</div><pre><code>' + escapeHtml(codeLines.join("\n")) + '</code></pre></div>');
  return output.join("");
}
function Home() {
  const [messages, setMessages] = useState([]);
  const [historyReady, setHistoryReady] = useState(false);
  const [chatSessions, setChatSessions] = useState([]);
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [memories, setMemories] = useState([]);
  const [memoryReady, setMemoryReady] = useState(false);
  const [memoryCloudSyncEnabled, setMemoryCloudSyncEnabled] = useState(false);
  const [memoryCloudSyncReady, setMemoryCloudSyncReady] = useState(false);
  const [memoryCloudSyncAvailable, setMemoryCloudSyncAvailable] = useState(false);
  const [memoryCloudSyncBusy, setMemoryCloudSyncBusy] = useState(false);
  const [memoryCloudSyncStatus, setMemoryCloudSyncStatus] = useState("Local device only");
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [agentActivity, setAgentActivity] = useState("");
  const [listening, setListening] = useState(false);
  const [voiceLanguage, setVoiceLanguage] = useState("hi-IN");
  const [error, setError] = useState("");

  const [taskMode, setTaskMode] =
    useState("chat");

  const [searchOpen, setSearchOpen] =
    useState(false);

  const [searchQuery, setSearchQuery] =
    useState("");
  const [composerToolsOpen, setComposerToolsOpen] = useState(false);
  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);
  const [historyQuery, setHistoryQuery] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [enterToSend, setEnterToSend] = useState(true);
  const [compactChat, setCompactChat] = useState(false);
  const [preferencesReady, setPreferencesReady] = useState(false);
  const [pinnedSessionIds, setPinnedSessionIds] = useState(() => {
    if (typeof window === "undefined") return [];
    try { return JSON.parse(window.localStorage.getItem("orion-ai-pinned-sessions-v1") || "[]"); } catch { return []; }
  });

  useEffect(() => {
    try {
      setEnterToSend(window.localStorage.getItem("orion-enter-to-send-v1") !== "false");
      setCompactChat(window.localStorage.getItem("orion-compact-chat-v1") === "true");
    } catch {} finally {
      setPreferencesReady(true);
    }
  }, []);

  useEffect(() => {
    if (!preferencesReady) return;
    try {
      window.localStorage.setItem("orion-enter-to-send-v1", String(enterToSend));
      window.localStorage.setItem("orion-compact-chat-v1", String(compactChat));
    } catch {}
  }, [enterToSend, compactChat, preferencesReady]);

  const messagesRef = useRef(null);
  const scrollAnimationFrameRef = useRef(null);
  const programmaticScrollRef = useRef(false);
  const programmaticScrollTimerRef = useRef(null);
  const touchStartYRef = useRef(null);
  const composerRef = useRef(null);
  const abortRef = useRef(null);
  const recognitionRef = useRef(null);
  const voiceInputBaseRef = useRef("");

  const shouldFollowRef = useRef(true);

  const activeTask = useMemo(() => {
    return (
      TASK_MODES.find(
        (task) => task.id === taskMode
      ) || TASK_MODES[0]
    );
  }, [taskMode]);

  const hasMessages =
    messages.length > 0;

  const visibleSuggestions =
    SUGGESTIONS.slice(0, 4);

  const visibleHomeActions =
    HOME_ACTIONS;
  const scrollToBottom = useCallback(() => {
    const container = messagesRef.current;
    if (!container || !shouldFollowRef.current) return;
    if (scrollAnimationFrameRef.current !== null) return;

    const step = () => {
      const current = messagesRef.current;
      if (!current || !shouldFollowRef.current) {
        scrollAnimationFrameRef.current = null;
        return;
      }

      const distance = current.scrollHeight - current.scrollTop - current.clientHeight;
      if (distance <= 1) {
        current.scrollTop = current.scrollHeight;
        scrollAnimationFrameRef.current = null;
        return;
      }

      // Move a small distance each frame. Recompute the target as streamed
      // text and activity updates change the message height.
      programmaticScrollRef.current = true;
      current.scrollTop += Math.min(18, Math.max(1, distance * 0.14));
      if (programmaticScrollTimerRef.current !== null) {
        window.clearTimeout(programmaticScrollTimerRef.current);
      }
      programmaticScrollTimerRef.current = window.setTimeout(() => {
        programmaticScrollRef.current = false;
        programmaticScrollTimerRef.current = null;
      }, 100);
      scrollAnimationFrameRef.current = window.requestAnimationFrame(step);
    };

    scrollAnimationFrameRef.current = window.requestAnimationFrame(step);
  }, []);

  const stopProgrammaticFollow = useCallback(() => {
    shouldFollowRef.current = false;
    programmaticScrollRef.current = false;
    if (scrollAnimationFrameRef.current !== null) {
      window.cancelAnimationFrame(scrollAnimationFrameRef.current);
      scrollAnimationFrameRef.current = null;
    }
    if (programmaticScrollTimerRef.current !== null) {
      window.clearTimeout(programmaticScrollTimerRef.current);
      programmaticScrollTimerRef.current = null;
    }
  }, []);

  const handleMessageWheel = useCallback((event) => {
    if (event.deltaY < 0) stopProgrammaticFollow();
  }, [stopProgrammaticFollow]);

  const handleMessageTouchStart = useCallback((event) => {
    touchStartYRef.current = event.touches?.[0]?.clientY ?? null;
  }, []);

  const handleMessageTouchMove = useCallback((event) => {
    const nextY = event.touches?.[0]?.clientY;
    if (typeof nextY !== "number" || typeof touchStartYRef.current !== "number") return;
    const delta = nextY - touchStartYRef.current;
    if (Math.abs(delta) > 6) {
      // A finger moving down means the reader is scrolling back to earlier content.
      if (delta > 0) stopProgrammaticFollow();
      touchStartYRef.current = nextY;
    }
  }, [stopProgrammaticFollow]);

  const handleMessageScroll = useCallback(() => {
    const container = messagesRef.current;
    if (!container || programmaticScrollRef.current) return;

    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    shouldFollowRef.current = distanceFromBottom < 120;

    if (!shouldFollowRef.current && scrollAnimationFrameRef.current !== null) {
      window.cancelAnimationFrame(scrollAnimationFrameRef.current);
      scrollAnimationFrameRef.current = null;
    }
  }, []);

  useEffect(() => () => {
    if (scrollAnimationFrameRef.current !== null) {
      window.cancelAnimationFrame(scrollAnimationFrameRef.current);
    }
    if (programmaticScrollTimerRef.current !== null) {
      window.clearTimeout(programmaticScrollTimerRef.current);
    }
  }, []);

  useEffect(() => {
    try {
      const savedSessions = JSON.parse(window.localStorage.getItem("orion-ai-chat-sessions-v1") || "[]");
      const validSessions = Array.isArray(savedSessions)
        ? savedSessions.filter((session) =>
            session &&
            typeof session.id === "string" &&
            Array.isArray(session.messages) &&
            session.messages.length > 0
          ).slice(0, 30)
        : [];
      const savedActiveId = window.localStorage.getItem("orion-ai-active-session-v1");
      const activeSession = validSessions.find((session) => session.id === savedActiveId);

      if (activeSession) {
        setChatSessions(validSessions);
        setActiveSessionId(activeSession.id);
        setMessages(activeSession.messages.slice(-100));
        setTaskMode(activeSession.mode || "chat");
      } else {
        const legacy = JSON.parse(window.localStorage.getItem("orion-ai-chat-history-v1") || "[]");
        const validLegacy = Array.isArray(legacy)
          ? legacy.filter((item) =>
              item &&
              typeof item.id === "string" &&
              (item.role === "user" || item.role === "assistant") &&
              typeof item.content === "string"
            ).slice(-100)
          : [];
        if (validLegacy.length) {
          const id = "migrated-" + Date.now();
          const firstUserMessage = validLegacy.find((item) => item.role === "user")?.content || "Previous conversation";
          const migrated = {
            id,
            title: String(firstUserMessage).slice(0, 56),
            messages: validLegacy,
            mode: "chat",
            updatedAt: Date.now(),
          };
          const nextSessions = [migrated, ...validSessions].slice(0, 30);
          setChatSessions(nextSessions);
          setActiveSessionId(id);
          setMessages(validLegacy);
          window.localStorage.setItem("orion-ai-chat-sessions-v1", JSON.stringify(nextSessions));
          window.localStorage.setItem("orion-ai-active-session-v1", id);
        } else {
          setChatSessions(validSessions);
          setActiveSessionId(null);
        }
      }
    } catch (storageError) {
      console.warn("ORION history could not be restored:", storageError);
    } finally {
      setHistoryReady(true);
    }
  }, []);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("orion-ai-memory-v1");
      if (saved) setMemories(normalizeMemories(JSON.parse(saved)));
    } catch (storageError) {
      console.warn("ORION memory could not be restored:", storageError);
    } finally {
      setMemoryReady(true);
    }
  }, []);

  useEffect(() => {
    if (!memoryReady) return;
    try {
      window.localStorage.setItem("orion-ai-memory-v1", JSON.stringify(normalizeMemories(memories)));
    } catch (storageError) {
      console.warn("ORION memory could not be saved:", storageError);
    }
  }, [memories, memoryReady]);

  useEffect(() => {
    if (!memoryReady) return undefined;
    let active = true;
    fetch("/api/memory", { cache: "no-store" }).then(async (response) => {
      if (!response.ok) {
        if (active) setMemoryCloudSyncStatus(response.status === 401 ? "Sign in to enable account sync." : "Account sync is not configured.");
        return;
      }
      const data = await response.json();
      if (!active || !data.authenticated) return;
      setMemoryCloudSyncAvailable(true);
      if (data.syncEnabled === true) {
        const merged = normalizeMemories([...(data.memories || []), ...normalizeMemories(memories)]);
        setMemories(merged);
        const saved = await fetch("/api/memory", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: true, memories: merged }) });
        if (!saved.ok) throw new Error("Cloud memory merge failed.");
        if (active) { setMemoryCloudSyncEnabled(true); setMemoryCloudSyncStatus("Account memory synced."); }
      } else if (active) {
        setMemoryCloudSyncStatus("Local device only. Cloud sync is off.");
      }
    }).catch(() => { if (active) setMemoryCloudSyncStatus("Account sync unavailable; local memory is safe."); })
      .finally(() => { if (active) setMemoryCloudSyncReady(true); });
    return () => { active = false; };
  }, [memoryReady]);

  const handleMemoryCloudSyncChange = useCallback(async (enabled) => {
    if (!memoryCloudSyncReady || memoryCloudSyncBusy) return;
    setMemoryCloudSyncBusy(true);
    try {
      const response = await fetch("/api/memory", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled, memories: enabled ? normalizeMemories(memories) : [] }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Account memory request failed.");
      setMemoryCloudSyncEnabled(data.enabled === true);
      if (enabled && Array.isArray(data.memories)) setMemories(normalizeMemories(data.memories));
      setMemoryCloudSyncStatus(enabled ? "Account sync enabled." : "Cloud copy deleted; local memory kept.");
    } catch (error) {
      setMemoryCloudSyncStatus(error.message || "Account sync failed; local memory is safe.");
    } finally { setMemoryCloudSyncBusy(false); }
  }, [memories, memoryCloudSyncReady, memoryCloudSyncBusy]);

  useEffect(() => {
    if (!memoryCloudSyncReady || !memoryCloudSyncEnabled || memoryCloudSyncBusy) return undefined;
    let active = true;
    fetch("/api/memory", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ enabled: true, memories: normalizeMemories(memories) }) })
      .then((response) => { if (!response.ok) throw new Error("Sync failed"); if (active) setMemoryCloudSyncStatus("Account memory synced."); })
      .catch(() => { if (active) setMemoryCloudSyncStatus("Sync failed; local memory is still saved."); });
    return () => { active = false; };
  }, [memories, memoryCloudSyncEnabled, memoryCloudSyncReady, memoryCloudSyncBusy]);


  useEffect(() => {
    try { window.localStorage.setItem("orion-ai-pinned-sessions-v1", JSON.stringify(pinnedSessionIds)); } catch {}
  }, [pinnedSessionIds]);

  useEffect(() => {
    if (!historyReady) return;
    try {
      if (!messages.length || !activeSessionId) {
        if (!activeSessionId) {
          window.localStorage.removeItem("orion-ai-active-session-v1");
          window.localStorage.removeItem("orion-ai-chat-history-v1");
        }
        return;
      }
      const safeMessages = messages.slice(-100);
      const firstUserMessage = safeMessages.find((item) => item.role === "user")?.content || "New conversation";
      const session = {
        id: activeSessionId,
        title: String(firstUserMessage).replace(/\s+/g, " ").slice(0, 56),
        messages: safeMessages,
        mode: taskMode,
        updatedAt: Date.now(),
      };
      setChatSessions((current) => {
        const next = [session, ...current.filter((item) => item.id !== activeSessionId)]
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .slice(0, 30);
        window.localStorage.setItem("orion-ai-chat-sessions-v1", JSON.stringify(next));
        return next;
      });
      window.localStorage.setItem("orion-ai-active-session-v1", activeSessionId);
      window.localStorage.setItem("orion-ai-chat-history-v1", JSON.stringify(safeMessages));
    } catch (storageError) {
      console.warn("ORION history could not be saved:", storageError);
    }
  }, [messages, historyReady, activeSessionId, taskMode]);

  useEffect(() => {
    if (!hasMessages) {
      return;
    }

    scrollToBottom(false);
  }, [
    messages,
    hasMessages,
    scrollToBottom,
  ]);

  useEffect(() => {
    if (!composerRef.current) {
      return;
    }

    composerRef.current.style.height = "auto";

    const nextHeight =
      Math.min(
        composerRef.current.scrollHeight,
        220
      );

    composerRef.current.style.height =
      `${nextHeight}px`;
  }, [input]);

  const createId = useCallback(() => {
    return `${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 9)}`;
  }, []);

  const downloadChat = useCallback(() => {
    const transcript = formatChatTranscript(messages);
    if (!transcript) return;

    const blob = new Blob(["\\uFEFF", transcript], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `orion-ai-chat-${new Date().toISOString().slice(0, 10)}.txt`;
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [messages]);

  const startNewChat = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }

    setLoading(false);
    setAgentActivity("");
    setListening(false);
    setError("");
    setMessages([]);
    setActiveSessionId(null);
    window.localStorage.removeItem("orion-ai-active-session-v1");
    setInput("");
    setSearchOpen(false);
    setSearchQuery("");

    shouldFollowRef.current = true;

    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
    }

    setTimeout(() => {
      composerRef.current?.focus();
    }, 100);
  }, [messages, createId]);

  const stopGeneration = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }

    setLoading(false);
    setAgentActivity("");
  }, []);

  const buildHistory = useCallback(
    (currentMessages) => {
      return currentMessages
        .filter(
          (message) =>
            message.role === "user" ||
            message.role === "assistant"
        )
        .slice(-20)
        .map((message) => ({
          role: message.role,
          content: getText(message.content),
        }));
    },
    []
  );

  const sendMessage = useCallback(
    async (customMessage = null, requestedTaskMode = null) => {
      const messageText =
        typeof customMessage === "string"
          ? customMessage.trim()
          : input.trim();

      if (!messageText || loading) {
        return;
      }

      // Live facts and navigation need retrieval tools, so route those requests
      // to the Agent engine even when the user started in ordinary Chat mode.
      const autoAgent = shouldUseAgentMode(messageText);
      const effectiveTaskMode = autoAgent ? "agent" : "chat";

      if (abortRef.current) {
        abortRef.current.abort();
      }

      setError("");
      setInput("");
      setLoading(true);
      setTaskMode(effectiveTaskMode);
      setAgentActivity(autoAgent ? "काम का विश्लेषण कर रहा हूँ…" : "");
      if (!activeSessionId) setActiveSessionId(createId());

      shouldFollowRef.current = true;

      const userMessage = {
        id: createId(),
        role: "user",
        content: messageText,
        createdAt: Date.now(),
      };

      const assistantId = createId();

      const assistantMessage = {
        id: assistantId,
        role: "assistant",
        content: "",
        createdAt: Date.now(),
      };

      const nextMessages = [
        ...messages,
        userMessage,
      ];

      setMessages([
        ...nextMessages,
        assistantMessage,
      ]);

      shouldFollowRef.current = true;
      requestAnimationFrame(() => scrollToBottom());

      const controller =
        new AbortController();

      abortRef.current = controller;

      try {
        const endpoint =
          effectiveTaskMode === "agent"
            ? "/api/agent"
            : "/api/chat";

        let response = await fetchWithNetworkRetry(
          endpoint,
          {
            method: "POST",
            headers: {
              "Content-Type":
                "application/json",
            },
            signal: controller.signal,
            body: JSON.stringify({
              message: messageText,
              taskMode: effectiveTaskMode,
              messages:
                buildHistory(messages),
              memories: normalizeMemories(memories),
            }),
          }
        );

        // If normal Chat fails at the transport/provider layer, transparently
        // retry the same prompt through the deeper Agent engine in this message.
        if (!response.ok && endpoint === "/api/chat") {
          setTaskMode("agent");
          setAgentActivity("Chat उपलब्ध नहीं है — Agent से दोबारा कोशिश कर रहा हूँ…");
          response = await fetchWithNetworkRetry("/api/agent", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
              message: messageText,
              taskMode: "agent",
              messages: buildHistory(messages),
              memories: normalizeMemories(memories),
            }),
          });
        }

        if (!response.ok) {
          let errorMessage =
            "Something went wrong.";

          try {
            const errorData =
              await response.json();

            errorMessage =
              errorData?.error ||
              errorMessage;
          } catch {
            const errorText =
              await response.text();

            if (errorText) {
              errorMessage = errorText;
            }
          }

          throw new Error(errorMessage);
        }

        if (!response.body) {
          throw new Error(
            "AI response stream is unavailable."
          );
        }const reader =
          response.body.getReader();

        const decoder =
          new TextDecoder();

        let buffer = "";
        let fullAnswer = "";

        const updateAssistant = (
          content
        ) => {
          setMessages((current) =>
            current.map((message) =>
              message.id === assistantId
                ? {
                    ...message,
                    content,
                  }
                : message
            )
          );
        };

        while (true) {
          const {
            value,
            done,
          } = await reader.read();

          if (done) {
            break;
          }

          buffer += decoder.decode(
            value,
            {
              stream: true,
            }
          );

          buffer = consumeSseBuffer(buffer, (parsed) => {
            if (parsed?.orion_status && typeof parsed.orion_status.detail === "string") {
              setAgentActivity(parsed.orion_status.detail);
            }
            const delta = parsed?.choices?.[0]?.delta?.content;
            if (typeof delta === "string" && delta.length > 0) {
              fullAnswer += delta;
              updateAssistant(fullAnswer);
            }
          });
        }

        if (buffer) {
          consumeSseBuffer(buffer, (parsed) => {
            if (parsed?.orion_status && typeof parsed.orion_status.detail === "string") setAgentActivity(parsed.orion_status.detail);
            const delta = parsed?.choices?.[0]?.delta?.content;
            if (typeof delta === "string" && delta) { fullAnswer += delta; updateAssistant(fullAnswer); }
          }, { flush: true });
        }
        if (shouldEscalateAfterChat(messageText, fullAnswer) && endpoint === "/api/chat") {
          setTaskMode("agent");
          setAgentActivity("जवाब की जाँच के लिए Agent सक्रिय कर रहा हूँ…");
          const agentResponse = await fetchWithNetworkRetry("/api/agent", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
              message: messageText,
              taskMode: "agent",
              messages: buildHistory([...messages, userMessage]),
              memories: normalizeMemories(memories),
            }),
          });
          if (!agentResponse.ok || !agentResponse.body) {
            updateAssistant(fullAnswer || "Normal Chat aur Agent dono abhi jawab nahi de paaye. Kripya dobara try karein.");
          } else {
            const agentReader = agentResponse.body.getReader();
            let agentBuffer = "";
            let agentAnswer = "";
            while (true) {
              const { value, done } = await agentReader.read();
              if (done) break;
              agentBuffer += decoder.decode(value, { stream: true });
              agentBuffer = consumeSseBuffer(agentBuffer, (parsed) => {
                if (parsed?.orion_status && typeof parsed.orion_status.detail === "string") {
                  setAgentActivity(parsed.orion_status.detail);
                }
                const delta = parsed?.choices?.[0]?.delta?.content;
                if (typeof delta === "string" && delta) {
                  agentAnswer += delta;
                  updateAssistant(agentAnswer);
                }
              });
            }
            if (agentBuffer) {
              consumeSseBuffer(agentBuffer, (parsed) => {
                if (parsed?.orion_status && typeof parsed.orion_status.detail === "string") setAgentActivity(parsed.orion_status.detail);
                const delta = parsed?.choices?.[0]?.delta?.content;
                if (typeof delta === "string" && delta) { agentAnswer += delta; updateAssistant(agentAnswer); }
              }, { flush: true });
            }
            if (!agentAnswer.trim()) updateAssistant("Agent Mode bhi abhi verified jawab nahi de paaya. Kripya dobara try karein.");
          }
        } else if (!fullAnswer.trim()) {
          updateAssistant("Mujhe abhi koi response nahi mila. Please dobara try karo.");
        }
      } catch (requestError) {
        if (
          requestError?.name ===
          "AbortError"
        ) {
          return;
        }

        const message =
          requestError instanceof TypeError
            ? "इंटरनेट कनेक्शन अस्थायी रूप से टूट गया। ORION ने एक बार दोबारा प्रयास किया, लेकिन जवाब नहीं मिल सका। कनेक्शन जाँचकर फिर कोशिश करें।"
            : requestError?.message || "AI response nahi aa saka.";

        setError(message);

        setMessages((current) =>
          current.map((item) =>
            item.id === assistantId
              ? {
                  ...item,
                  content: message,
                }
              : item
          )
        );
      } finally {
        // An aborted request may settle after the user has already started a
        // new one. Only the request that still owns the ref may clear UI state.
        if (abortRef.current === controller) {
          abortRef.current = null;
          setLoading(false);
          setAgentActivity("");
        }

        setTimeout(() => {
          scrollToBottom(false);
        }, 50);
      }
    },
    [
      input,
      loading,
      messages,
      taskMode,
      createId,
      buildHistory,
      memories,
      scrollToBottom,
      activeSessionId,
    ]
  );

  const handleSubmit = useCallback(
    async (event) => {
      event?.preventDefault();

      await sendMessage();
    },
    [sendMessage]
  );

  const handleSuggestion = useCallback(
    async (suggestion) => {
      await sendMessage(suggestion);
    },
    [sendMessage]
  );

  const handleHomeAction = useCallback(
    async (action) => {
      await sendMessage(action.prompt, action.mode || taskMode);
    },
    [sendMessage, taskMode]
  );

  const openChatSession = useCallback((session) => {
    if (!session?.id || !Array.isArray(session.messages)) return;
    if (abortRef.current) abortRef.current.abort();
    setLoading(false);
    setError("");
    setMessages(session.messages.slice(-100));
    setActiveSessionId(session.id);
    setTaskMode(session.mode || "chat");
    setInput("");
    setSearchOpen(false);
    setSearchQuery("");
    window.localStorage.setItem("orion-ai-active-session-v1", session.id);
    shouldFollowRef.current = true;
  }, []);

  const deleteChatSession = useCallback((sessionId) => {
    const session = chatSessions.find((item) => item.id === sessionId);
    if (!session || !window.confirm(`Delete “${session.title || "this chat"}”?`)) return;
    const nextSessions = chatSessions.filter((item) => item.id !== sessionId);
    setChatSessions(nextSessions);
    setPinnedSessionIds((ids) => {
      const next = ids.filter((id) => id !== sessionId);
      window.localStorage.setItem("orion-ai-pinned-sessions-v1", JSON.stringify(next));
      return next;
    });
    window.localStorage.setItem("orion-ai-chat-sessions-v1", JSON.stringify(nextSessions));
    if (activeSessionId === sessionId) {
      if (abortRef.current) abortRef.current.abort();
      setLoading(false);
      setMessages([]);
      setActiveSessionId(null);
      setInput("");
      window.localStorage.removeItem("orion-ai-active-session-v1");
      window.localStorage.removeItem("orion-ai-chat-history-v1");
    }
  }, [chatSessions, activeSessionId]);

  const deleteAllChatSessions = useCallback(() => {
    if (!chatSessions.length || !window.confirm("Delete all chat history? This cannot be undone.")) return;
    if (abortRef.current) abortRef.current.abort();
    setLoading(false);
    setChatSessions([]);
    setPinnedSessionIds([]);
    setMessages([]);
    setActiveSessionId(null);
    setInput("");
    window.localStorage.removeItem("orion-ai-chat-sessions-v1");
    window.localStorage.removeItem("orion-ai-active-session-v1");
    window.localStorage.removeItem("orion-ai-chat-history-v1");
    window.localStorage.removeItem("orion-ai-pinned-sessions-v1");
  }, [chatSessions.length]);

  const runQuickAction = useCallback((mode, prompt) => {
    sendMessage(prompt, mode);
  }, [sendMessage]);

  const handleKeyDown = useCallback(
    (event) => {
      // Preserve IME composition (Hindi and other input methods): Enter
      // confirms the composed text and must not submit the chat.
      if (event.nativeEvent?.isComposing || event.keyCode === 229) return;

      if (event.key === "Enter" && !event.shiftKey && enterToSend) {
        event.preventDefault();
        if (!loading) sendMessage();
      }
    },
    [loading, sendMessage, enterToSend]
  );

  const filteredMessages = useMemo(() => {
    const query =
      searchQuery.trim().toLowerCase();

    if (!query) {
      return messages;
    }

    return messages.filter(
      (message) =>
        getText(message.content)
          .toLowerCase()
          .includes(query)
    );
  }, [messages, searchQuery]);
    useEffect(() => {
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }

      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {}
      }
    };
  }, []);

  const startVoice = useCallback(() => {
    if (loading || typeof window === "undefined") return;

    // Ref guard prevents two SpeechRecognition instances from starting
    // during fast taps before React has rendered the listening state.
    if (recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch (stopError) {
        console.warn("ORION voice stop failed:", stopError);
      }
      setListening(false);
      return;
    }

    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setError("इस ब्राउज़र में Voice Typing उपलब्ध नहीं है। ORION AI को Android Chrome में खोलें और Microphone permission Allow करें।");
      return;
    }

    setError("");
    try {
      const recognition = new SpeechRecognition();
      recognition.lang = voiceLanguage;
      // Keep the microphone open for a natural, longer dictation session.
      // Chrome may still end a session on its own; the user can always stop it
      // with the same mic button.
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      voiceInputBaseRef.current = input.trim();

      recognition.onstart = () => {
        setListening(true);
        setError("");
      };

      recognition.onresult = (event) => {
        // Show interim words immediately (ChatGPT-like live dictation), then
        // replace them with finalized speech as the browser confirms it.
        const finalParts = [];
        const interimParts = [];
        for (let i = 0; i < event.results.length; i += 1) {
          const result = event.results[i];
          const transcript = result?.[0]?.transcript?.trim();
          if (!transcript) continue;
          if (result.isFinal) finalParts.push(transcript);
          else interimParts.push(transcript);
        }

        const finalizedText = mergeRecognizedSegments(finalParts);
        const liveText = interimParts.join(" ").replace(/\s+/g, " ").trim();
        const recognizedText = [finalizedText, liveText].filter(Boolean).join(" ").trim();
        const base = voiceInputBaseRef.current;
        if (recognizedText) {
          setInput(base ? `${base} ${recognizedText}` : recognizedText);
        }
      };

      recognition.onerror = (event) => {
        const messages = {
          "not-allowed": "Microphone permission Block है। Android Settings → Apps → Chrome → Permissions → Microphone को Allow करें, फिर पेज Reload करें।",
          "service-not-allowed": "Voice recognition service को अनुमति नहीं मिली। Chrome की Microphone permission Allow करें।",
          "audio-capture": "फोन का Microphone उपलब्ध नहीं है। Microphone access जाँचें।",
          "no-speech": "आवाज़ सुनाई नहीं दी। Mic दबाकर साफ़ और पास से बोलें।",
          "network": "Voice recognition के लिए Internet connection उपलब्ध नहीं है।",
          "language-not-supported": `इस browser में ${voiceLanguage === "hi-IN" ? "Hindi" : "English (India)"} voice recognition उपलब्ध नहीं है।`,
          "aborted": "",
        };
        setListening(false);
        const message = messages[event.error] ?? `Voice input error: ${event.error || "unknown"}`;
        if (message) setError(message);
      };

      recognition.onend = () => {
        setListening(false);
        if (recognitionRef.current === recognition) recognitionRef.current = null;
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch (voiceError) {
      recognitionRef.current = null;
      setListening(false);
      setError(voiceError?.name === "NotAllowedError" || voiceError?.name === "SecurityError"
        ? "Microphone permission नहीं मिली। Chrome की Site settings में Microphone को Allow करें और Reload करें।"
        : `Voice input शुरू नहीं हो पाया: ${voiceError?.message || "कृपया दोबारा कोशिश करें"}`);
    }
  }, [loading, input, voiceLanguage]);
  const speakText = useCallback((text) => {
    if (
      typeof window === "undefined" ||
      !window.speechSynthesis ||
      !text
    ) {
      return;
    }

    window.speechSynthesis.cancel();

    const cleanText = text
      .replace(/[*#`]/g, "")
      .replace(/\n+/g, " ")
      .trim();

    const utterance =
      new SpeechSynthesisUtterance(cleanText);

    utterance.lang = "hi-IN";
    utterance.rate = 0.95;
    utterance.pitch = 1;

    window.speechSynthesis.speak(
      utterance
    );
  }, []);
  const currentSearchResults = useMemo(() => {
    if (!searchQuery.trim()) {
      return messages;
    }

    const query =
      searchQuery.trim().toLowerCase();

    return messages.filter((message) =>
      getText(message.content)
        .toLowerCase()
        .includes(query)
    );
  }, [messages, searchQuery]);

  const isHome = !hasMessages;
  return (
  <>

    <main className={compactChat ? "orion-app orion-compact-chat" : "orion-app"}>
      <div className="orion-glow glow-one" />
      <div className="orion-glow glow-two" />

      <header className="topbar orion-topbar">
        <button className="history-toggle" onClick={() => setHistoryDrawerOpen(true)} type="button" aria-label="Open chat history" title="Chat history"><span>☰</span></button>
        {hasMessages && <button className="back-home-button" onClick={startNewChat} type="button" aria-label="Back to home">‹</button>}
        <button className="brand-button" onClick={startNewChat} type="button" aria-label="ORION AI Home">
          <span className="brand-orbit">✦</span>
          <span className="brand-copy">
            <span className="brand-text">ORION AI</span>
            <small>Intelligent Companion</small>
          </span>
        </button>
        <div className="top-actions">
          {hasMessages && <span className="mode-pill">Automatic</span>}
          <OrionMemoryPanel memories={memories} onChange={setMemories} cloudSyncEnabled={memoryCloudSyncEnabled} cloudSyncStatus={memoryCloudSyncStatus} cloudSyncBusy={memoryCloudSyncBusy || !memoryCloudSyncReady || !memoryCloudSyncAvailable} onCloudSyncChange={handleMemoryCloudSyncChange} />
          {hasMessages && (
            <button className="top-button" onClick={downloadChat} type="button" aria-label="Download chat" title="Download chat">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v3h16v-3" /></svg>
            </button>
          )}
          <a className="new-chat-button" href="/agents" aria-label="Open Agent Control Room">Agent Control Room</a>
          <button className="new-chat-button" onClick={startNewChat} type="button">+ New chat</button>
        </div>
      </header>

      {historyDrawerOpen && <div className="history-drawer-backdrop" onClick={() => setHistoryDrawerOpen(false)}>
        <aside className="history-drawer" aria-label="Chat history" onClick={(event) => event.stopPropagation()}>
          <div className="history-drawer-head"><strong><span className="drawer-brand-mark">✦</span> ORION AI</strong><button type="button" onClick={() => setHistoryDrawerOpen(false)} aria-label="Close menu">×</button></div>
          <button type="button" className="history-new-chat" onClick={() => { startNewChat(); setHistoryQuery(""); setHistoryDrawerOpen(false); }}>＋ New chat</button>
          <nav className="drawer-navigation" aria-label="ORION navigation">
            <button type="button" className="active" onClick={() => { startNewChat(); setHistoryDrawerOpen(false); }}>⌂ <span>Home</span></button>
            <button type="button" onClick={() => { window.location.assign("/workspace"); }}>▦ <span>Tools</span></button>

            <button type="button" onClick={() => { document.querySelector('[aria-label="Manage ORION memory"]')?.click(); setHistoryDrawerOpen(false); }}>◈ <span>Memory</span></button>
          </nav>
          <div className="drawer-history-title"><strong>Chat history</strong><span>{chatSessions.length}</span></div>
          <label className="history-search"><span>⌕</span><input value={historyQuery} onChange={(event) => setHistoryQuery(event.target.value)} placeholder="Search chats..." aria-label="Search chat history" /></label>
          <div className="history-drawer-list">
            {chatSessions.filter((session) => String(session.title || "").toLowerCase().includes(historyQuery.trim().toLowerCase())).length ? chatSessions.filter((session) => String(session.title || "").toLowerCase().includes(historyQuery.trim().toLowerCase())).sort((a, b) => Number(pinnedSessionIds.includes(b.id)) - Number(pinnedSessionIds.includes(a.id)) || (b.updatedAt || 0) - (a.updatedAt || 0)).map((session) => <div key={session.id} className={session.id === activeSessionId ? "history-session active" : "history-session"}>
              <button type="button" className="history-session-open" onClick={() => { openChatSession(session); setHistoryDrawerOpen(false); }}>
                <span className="history-session-icon">▢</span><span><strong>{session.title || "Conversation"}</strong><small>Automatic · {new Date(session.updatedAt || Date.now()).toLocaleDateString("en-IN")}</small></span>
              </button>
              <button type="button" className={pinnedSessionIds.includes(session.id) ? "history-pin pinned" : "history-pin"} aria-label={pinnedSessionIds.includes(session.id) ? "Unpin chat" : "Pin chat"} title={pinnedSessionIds.includes(session.id) ? "Unpin chat" : "Pin chat"} onClick={() => setPinnedSessionIds((ids) => ids.includes(session.id) ? ids.filter((id) => id !== session.id) : [...ids, session.id])}>⌖</button>
              <button type="button" className="history-delete" aria-label="Delete chat" title="Delete chat" onClick={() => deleteChatSession(session.id)}>▤</button>
            </div>) : <p className="history-empty">{historyQuery ? "No matching chats." : "Your conversations will appear here."}</p>}
          </div>
          <button type="button" className="history-delete-all" onClick={deleteAllChatSessions} disabled={!chatSessions.length}>▤ Delete all chats</button>
          <div className="history-drawer-bottom">
            <button type="button" className="history-footer-action" onClick={() => { setSettingsOpen(true); setHistoryDrawerOpen(false); }}>⚙ Settings</button>
            <button type="button" className="history-footer-action" onClick={() => { setHelpOpen(true); setHistoryDrawerOpen(false); }}>ⓘ Help & feedback</button>
            <strong>Powered by Dharm AI</strong>
          </div>
        </aside>
      </div>}

      {settingsOpen && <div className="orion-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSettingsOpen(false); }}>
        <section className="orion-modal" role="dialog" aria-modal="true" aria-labelledby="orion-settings-title">
          <div className="orion-modal-head"><div><small>PERSONALIZE</small><h2 id="orion-settings-title">Settings</h2></div><button type="button" onClick={() => setSettingsOpen(false)} aria-label="Close settings">×</button></div>
          <div className="orion-setting-row"><div><strong>Enter to send</strong><p>Enter भेजने के लिए, Shift + Enter नई लाइन के लिए।</p></div><button type="button" role="switch" aria-checked={enterToSend} className={enterToSend ? "orion-switch active" : "orion-switch"} onClick={() => setEnterToSend(value => !value)}><span /></button></div>
          <div className="orion-setting-row"><div><strong>Compact chat</strong><p>Messages के बीच की जगह कम रखें।</p></div><button type="button" role="switch" aria-checked={compactChat} className={compactChat ? "orion-switch active" : "orion-switch"} onClick={() => setCompactChat(value => !value)}><span /></button></div>
          <a href="/offline-ai" className="orion-feedback-link" style={{marginTop:14}}>Open Offline AI ↗</a>
          <p className="orion-modal-note">आपकी preferences इसी device पर save होती हैं।</p>
        </section>
      </div>}

      {helpOpen && <div className="orion-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setHelpOpen(false); }}>
        <section className="orion-modal" role="dialog" aria-modal="true" aria-labelledby="orion-help-title">
          <div className="orion-modal-head"><div><small>ORION SUPPORT</small><h2 id="orion-help-title">Help & Feedback</h2></div><button type="button" onClick={() => setHelpOpen(false)} aria-label="Close help">×</button></div>
          <div className="orion-help-item"><strong>Chat कैसे भेजें?</strong><p>अपना सवाल लिखें और Send दबाएँ। Enter-to-send बंद हो तो Enter नई लाइन बनाएगा।</p></div>
          <div className="orion-help-item"><strong>Voice typing कैसे इस्तेमाल करें?</strong><p>Composer में microphone दबाएँ और browser की microphone permission दें।</p></div>
          <div className="orion-help-item"><strong>Chat history कहाँ मिलेगी?</strong><p>ऊपर बाएँ History खोलें। वहाँ chats खोज और pin कर सकते हैं।</p></div>
          <a className="orion-feedback-link" href="https://github.com/jaatdharm276-alt/dharm-ai/issues/new" target="_blank" rel="noopener noreferrer">Send feedback on GitHub ↗</a>
          <p className="orion-modal-note">GitHub पर नया issue खुलेगा। अपना feedback लिखकर स्वयं submit करें।</p>
        </section>
      </div>}

      {!hasMessages ? (
        <section className="home-screen home-dashboard">
          <section className="orion-reference-hero" aria-label="Welcome to ORION AI">
            <div className="orion-reference-copy">
              <p className="orion-hero-eyebrow">🙏 Namaste</p>
              <h1>Welcome to <span>ORION AI ✦</span></h1>
              <p className="orion-hero-subtitle">Intelligent Companion</p>
              <p className="orion-hero-description">Think clearly. Create freely. Move forward.</p>
            </div>
            <img className="orion-reference-robot" src="/orion-hero.svg" alt="ORION AI companion" />
          </section>



          <div className="dashboard-section-heading">
            <div><span className="section-kicker">EXPLORE ORION</span><h2>What would you like to do?</h2></div>
            <span className="online-pill"><i /> Ready</span>
          </div>

          <div className="feature-grid" id="orion-home-features">
            <button type="button" className="feature-tile tile-search" onClick={() => { setTaskMode("chat"); composerRef.current?.focus(); }}>
              <span className="tile-icon">⌕</span><strong>Ask anything</strong><small>Answers, ideas & explanations</small><span className="tile-arrow">↗</span>
            </button>
            <button type="button" className="feature-tile tile-agent" onClick={() => { composerRef.current?.focus(); }}>
              <span className="tile-icon">✧</span><strong>Deep tasks</strong><small>Automatic research & execution</small><span className="tile-arrow">↗</span>
            </button>
            <button type="button" className="feature-tile tile-memory" onClick={() => document.querySelector('[aria-label="Manage ORION memory"]')?.click()}>
              <span className="tile-icon">▱</span><strong>Smart memory</strong><small>Saved notes & useful context</small><span className="tile-arrow">↗</span>
            </button>
            <button type="button" className="feature-tile tile-study" onClick={() => { setTaskMode("study"); composerRef.current?.focus(); }}>
              <span className="tile-icon">⌘</span><strong>Study & learn</strong><small>Simple step-by-step learning</small><span className="tile-arrow">↗</span>
            </button>
            <button type="button" className="feature-tile tile-create" onClick={() => runQuickAction("agent", "Research this topic using available web search and cite sources.")}>
              <span className="tile-icon">◎</span><strong>Web research</strong><small>Sources & references</small><span className="tile-arrow">↗</span>
            </button>
            <button type="button" className="feature-tile tile-work" onClick={() => window.location.assign("/workspace")}>
              <span className="tile-icon">▦</span><strong>Tools</strong><small>Quick actions & utilities</small><span className="tile-arrow">↗</span>
            </button>
          </div>

          <form className="composer dashboard-composer" onSubmit={handleSubmit}>
            <span className="composer-spark">✧</span>
            <textarea
              ref={composerRef}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ask ORION anything…"
              rows={1}
              disabled={loading}
            />
            <select className="voice-language-select" aria-label="Voice input language" title="Voice input language" value={voiceLanguage} onChange={(event) => setVoiceLanguage(event.target.value)} disabled={listening || loading}><option value="hi-IN">हिंदी</option><option value="en-IN">English</option></select>
            <button type="button" className={listening ? "icon-button listening" : "icon-button"} onClick={startVoice} disabled={loading} aria-label={listening ? "Stop voice input" : "Start voice input"} aria-pressed={listening} title={listening ? "Listening… tap to stop" : "Speak in Hindi"}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3M9 21h6" /></svg>
            </button>
            <button type="submit" className="send-button" disabled={!input.trim() || loading} aria-label="Send message">↑</button>
          </form>
          <p className="composer-credit">Press Enter to send · Shift + Enter for a new line</p>

          <section className="home-quick-actions" id="orion-home-tools" aria-label="Quick actions">
            <div className="home-section-title"><span>✦</span><strong>Quick Actions</strong></div>
            <div className="quick-action-row">
              <button type="button" onClick={() => runQuickAction("work", "Help me write and explain code for this task.")}><span>⌘</span> Code</button>
              <button type="button" onClick={() => runQuickAction("agent", "Analyze this task carefully and report key findings.")}><span>▥</span> Analyze</button>
              <button type="button" onClick={() => runQuickAction("work", "Create a clear step-by-step plan for my goal.")}><span>☷</span> Plan</button>
              <button type="button" onClick={() => runQuickAction("agent", "Research this topic using available web search and cite sources.")}><span>◎</span> Research</button>
            </div>
          </section>

          <nav className="bottom-navigation" aria-label="Main navigation">
            <button type="button" className="active" onClick={startNewChat}><span>⌂</span>Home</button>
            <button type="button" onClick={() => document.getElementById("orion-home-features")?.scrollIntoView({ behavior: "smooth", block: "start" })}><span>⌕</span>Explore</button>
            <button type="button" onClick={() => window.location.assign("/workspace")}><span>✧</span>Tools</button>
            <button type="button" onClick={() => setHistoryDrawerOpen(true)}><span>◷</span>History</button>
            <button type="button" onClick={() => document.querySelector('[aria-label="Manage ORION memory"]')?.click()}><span>▦</span>More</button>
          </nav>
          <div className="dashboard-footer"><span><strong>Powered by Dharm AI</strong> · Created by Dharmraj jat</span></div>
        </section>
        ) : (
          <section className="chat-screen">
            <div
              ref={messagesRef}
              className="messages-container"
              onScroll={handleMessageScroll}
              onWheel={handleMessageWheel}
              onTouchStart={handleMessageTouchStart}
              onTouchMove={handleMessageTouchMove}
            >
              {searchQuery.trim() &&
              currentSearchResults.length === 0 ? (
                <div className="no-results">
                  No messages found.
                </div>
              ) : (
                currentSearchResults.map(
                  (message) => (
                    <article
                      key={message.id}
                      className={
                        message.role === "user"
                          ? "message user-message"
                          : "message assistant-message"
                      }
                    >
                      {message.role === "assistant" && <div className="assistant-avatar">✦</div>}

                      <div className={message.role === "assistant" ? "message-content assistant-card" : "message-content"}>
                        {message.role === "assistant" && (
                          <div className="assistant-message-heading">
                            <strong>ORION AI</strong>
                            {loading && message.id === messages[messages.length - 1]?.id
                              ? <span className="agent-live-pill thinking-pill">◌ Thinking…</span>
                              : null}
                          </div>
                        )}
                        {loading && message.role === "assistant" && message.id === messages[messages.length - 1]?.id && agentActivity ? (
                          <div className="activity-feed" role="status" aria-live="polite">
                            <div className="activity-feed-heading"><span>✧</span> ORION is working</div>
                            <div className="activity-item"><i className="activity-mark" />{agentActivity}</div>
                          </div>
                        ) : null}
                        {message.content ? (
                          <>
                          <div
                            className="message-rendered-content"
                            dangerouslySetInnerHTML={{
                              __html: formatMessage(message.content),
                            }}
                          />
                          {loading && message.role === "assistant" && message.id === messages[messages.length - 1]?.id && <span className="streaming-cursor" aria-label="ORION is writing" />}
                          {message.role === "assistant" && extractSources(message.content).length > 0 && (
                            <section className="source-results" aria-label="Search sources">
                              <div className="source-results-heading">
                                <span className="source-results-icon">↗</span>
                                <div><strong>Sources & references</strong><small>Links included in this answer</small></div>
                                <span className="source-count">{extractSources(message.content).length}</span>
                              </div>
                              <div className="source-results-grid">
                                {extractSources(message.content).map((source) => (
                                  <a className="source-result-card" href={source.url} target="_blank" rel="noopener noreferrer" key={source.url}>
                                    <span className="source-domain">{source.domain}</span>
                                    <strong>{source.title}</strong>
                                    <span className="source-open">Open source ↗</span>
                                  </a>
                                ))}
                              </div>
                            </section>
                          )}
                          </>
                        ) : loading &&
                          message.id ===
                            messages[
                              messages.length - 1
                            ]?.id ? (
                          <div className="thinking">
                            <span />
                            <span />
                            <span />
                          </div>
                        ) : null}
                        <div className="message-timestamp">{new Date(message.createdAt || Date.now()).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</div>
                      </div>
                    </article>
                  )
                )
              )}              {loading && (
                <button
                  type="button"
                  className="stop-button"
                  onClick={stopGeneration}
                >
                  ■ Stop generating
                </button>
              )}
            </div>

            {searchOpen && hasMessages && (
              <div id="orion-chat-search" className="search-panel search-panel-bottom">
                <input
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder="Search this chat..."
                  aria-label="Search this chat"
                  autoFocus
                />
              </div>
            )}
            {composerToolsOpen && (
              <div className="composer-tools-panel" role="group" aria-label="Composer options">
                <label className="voice-language-option">
                  <span>Voice input language</span>
                  <select className="voice-language-select" aria-label="Voice input language" value={voiceLanguage} onChange={(event) => setVoiceLanguage(event.target.value)} disabled={listening || loading}>
                    <option value="hi-IN">हिंदी</option>
                    <option value="en-IN">English</option>
                  </select>
                </label>
                <span className="composer-auto-mode-note">Automatic mode selection is on</span>
              </div>
            )}
            <form
              className="composer chat-composer"
              onSubmit={handleSubmit}
            >
              <div className="chat-composer-dock">
                <button type="button" className="composer-plus-button" aria-label="Voice language and composer options" aria-expanded={composerToolsOpen} onClick={() => setComposerToolsOpen((open) => !open)}>+</button>
                <textarea
                  ref={composerRef}
                  className="chat-input-line"
                  value={input}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="यहाँ संदेश लिखें…"
                  aria-label="Write a message to ORION AI"
                  rows={1}
                  disabled={loading}
                />
                <button
                  type="button"
                  className={listening ? "icon-button listening" : "icon-button"}
                  onClick={startVoice}
                  disabled={loading}
                  aria-label={listening ? "Stop voice input" : "Start voice input"}
                  aria-pressed={listening}
                  title={listening ? "Listening… tap to stop" : "Speak in Hindi"}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <rect x="9" y="3" width="6" height="12" rx="3" />
                    <path d="M5 11a7 7 0 0 0 14 0" />
                    <path d="M12 18v3" />
                    <path d="M9 21h6" />
                  </svg>
                </button>
                <button
                  type="submit"
                  className="send-button"
                  disabled={!input.trim() || loading}
                  aria-label="Send message"
                >
                  ↑
                </button>
              </div>
            </form>
            <p className="composer-credit">
              Powered by Dharm AI · Created by Dharmraj jat
            </p>
          </section>
        )}

        {error && (
          <div className="error-message">
            {error}
          </div>
        )}

      </main>
</>
);
}

export default Home; 
