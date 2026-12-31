"use client";

import OrionMemoryPanel from "../orion-memory-panel";
import { normalizeMemories } from "../../lib/orion-memory.mjs";
import { extractSources } from "../../lib/orion-sources.mjs";
import { escapeHtml } from "../../lib/orion-html.mjs";
import { formatChatTranscript } from "../../lib/orion-export.mjs";
import { mergeRecognizedSegments } from "../../lib/orion-voice.mjs";
import { shouldUseAgentMode, shouldEscalateAfterChat } from "../../lib/orion-routing.mjs";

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

          const lines =
            buffer.split("\n");

          buffer =
            lines.pop() || "";

          for (const rawLine of lines) {
            const line =
              rawLine.trim();

            if (!line) {
              continue;
            }

            if (
              line === "data: [DONE]" ||
              line === "[DONE]"
            ) {
              continue;
            }

            if (!line.startsWith("data:")) {
              continue;
            }

            const data =
              line.slice(5).trim();

            if (!data) {
              continue;
            }

            try {
              const parsed =
                JSON.parse(data);
              if (parsed?.orion_status && typeof parsed.orion_status.detail === "string") {
                setAgentActivity(parsed.orion_status.detail);
              }

              const delta =
                parsed?.choices?.[0]
                  ?.delta?.content;

              if (
                typeof delta ===
                "string" &&
                delta.length > 0
              ) {
                fullAnswer += delta;

                updateAssistant(
                  fullAnswer
                );
              }
            } catch {
              continue;
            }
          }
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
              const agentLines = agentBuffer.split("\n");
              agentBuffer = agentLines.pop() || "";
              for (const rawAgentLine of agentLines) {
                const agentLine = rawAgentLine.trim();
                if (!agentLine.startsWith("data:") || agentLine === "data: [DONE]") continue;
                try {
                  const parsed = JSON.parse(agentLine.slice(5).trim());
                  if (parsed?.orion_status && typeof parsed.orion_status.detail === "string") setAgentActivity(parsed.orion_status.detail);
                  const delta = parsed?.choices?.[0]?.delta?.content;
                  if (typeof delta === "string" && delta) {
                    agentAnswer += delta;
                    updateAssistant(agentAnswer);
                  }
                } catch { /* Ignore malformed stream frames and continue. */ }
              }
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
        abortRef.current = null;
        setLoading(false);
        setAgentActivity("");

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
    <style>{styles}</style>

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
          {hasMessages && taskMode !== "agent" && <span className="mode-pill">{activeTask.label}</span>}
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

const styles = `
  * {
    box-sizing: border-box;
  }

  html,
  body {
    margin: 0;
    padding: 0;
    width: 100%;
    min-height: 100%;
    font-family:
      Inter,
      system-ui,
      -apple-system,
      BlinkMacSystemFont,
      "Segoe UI",
      sans-serif;
    background: #ffffff;
    color: #151522;
  }

  body {
    overflow-x: hidden;
  }

  button,
  textarea,
  input {
    font: inherit;
  }

  button {
    cursor: pointer;
  }

  .orion-app {
    position: relative;
    min-height: 100vh;
    overflow: hidden;
    background:
      radial-gradient(
        circle at 50% 0%,
        rgba(124, 92, 255, 0.08),
        transparent 32%
      ),
      #ffffff;
  }

  .orion-glow {
    position: fixed;
    width: 280px;
    height: 280px;
    border-radius: 50%;
    filter: blur(90px);
    pointer-events: none;
    opacity: 0.18;
  }

  .glow-one {
    top: -120px;
    left: -100px;
    background: #8b5cf6;
  }

  .glow-two {
    right: -120px;
    bottom: -100px;
    background: #38bdf8;
  }

  .topbar {
    position: relative;
    z-index: 5;
    width: 100%;
    height: 68px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 22px;
    border-bottom: 1px solid
      rgba(30, 30, 60, 0.07);
    background: rgba(255, 255, 255, 0.86);
    backdrop-filter: blur(18px);
  }

  .brand-button {
    display: flex;
    align-items: center;
    gap: 9px;
    border: 0;
    background: transparent;
    color: #171326;
    padding: 6px;
  }

  .brand-orbit {
    width: 32px;
    height: 32px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    color: #7c3aed;
    font-size: 22px;
    box-shadow:
      0 0 14px rgba(124, 58, 237, 0.35),
      inset 0 0 10px
        rgba(56, 189, 248, 0.18);
  }

  .brand-text {
    font-size: 16px;
    font-weight: 800;
    letter-spacing: 0.08em;
  }

  .top-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .top-button,
  .new-chat-button {
    border: 1px solid
      rgba(30, 30, 60, 0.1);
    background: rgba(255, 255, 255, 0.9);
    color: #373044;
    border-radius: 12px;
    transition: 0.2s ease;
  }

  .top-button {
    width: 38px;
    height: 38px;
    display: grid;
    place-items: center;
  }

  .top-button svg {
    width: 18px;
    height: 18px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
  }

  .top-button:hover,
  .new-chat-button:hover {
    border-color: rgba(124, 58, 237, 0.3);
    box-shadow:
      0 4px 18px
      rgba(124, 58, 237, 0.1);
  }

  .new-chat-button {
    padding: 9px 13px;
    font-size: 13px;
    font-weight: 650;
  }

  .search-panel {
    position: relative;
    z-index: 4;
    width: min(620px, calc(100% - 32px));
    margin: 12px auto 0;
  }
  .search-panel-bottom {
    flex: 0 0 auto;
    width: 100%;
    margin: 0 auto 8px;
  }
  .chat-search-actions {
    display: flex;
    justify-content: flex-end;
    width: min(760px, 100%);
    margin: 7px auto 0;
    padding: 0 3px;
  }
  .chat-search-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    min-height: 38px;
    padding: 0 13px;
    border: 1px solid #cfe3f8;
    border-radius: 12px;
    background: #f1f8ff;
    color: #176db5;
    font-size: 13px;
    font-weight: 650;
    box-shadow: 0 3px 12px rgba(25, 112, 180, .08);
  }
  .chat-search-button svg {
    width: 18px;
    height: 18px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .chat-search-button:focus-visible {
    outline: 3px solid rgba(31, 130, 220, .25);
    outline-offset: 2px;
  }

  .search-panel input {
    width: 100%;
    padding: 12px 15px;
    border: 1px solid rgba(30, 30, 60, 0.12);
    border-radius: 14px;
    outline: none;
    background: #ffffff;
    box-shadow:
      0 8px 30px
      rgba(40, 30, 80, 0.08);
  }

  .search-panel input:focus {
    border-color: rgba(124, 58, 237, 0.45);
  }

  .home-screen {
    position: relative;
    z-index: 1;
    width: min(900px, calc(100% - 28px));
    min-height: calc(100vh - 68px);
    margin: 0 auto;
    padding: 58px 0 30px;
  }

  .hero {
    text-align: center;
  }

  .hero-logo {
    width: 72px;
    height: 72px;
    margin: 0 auto 18px;
    display: grid;
    place-items: center;
    border-radius: 24px;
    color: #7c3aed;
    font-size: 40px;
    background:
      linear-gradient(
        145deg,
        rgba(124, 58, 237, 0.1),
        rgba(56, 189, 248, 0.08)
      );
    box-shadow:
      0 0 35px
      rgba(124, 58, 237, 0.22);
  }

  .namaste {
    margin: 0 0 9px;
    color: #6d5c86;
    font-size: 14px;
  }

  .hero h1 {
    margin: 0;
    font-size: clamp(30px, 6vw, 52px);
    line-height: 1.1;
    letter-spacing: -0.04em;
  }

  .hero h1 span {
    color: #7442d8;
  }

  .tagline {
    margin: 13px 0 4px;
    color: #625b6f;
    font-size: 16px;
  }

  .credit,
  .composer-credit {
    color: #8a8195;
    font-size: 11px;
    letter-spacing: 0.04em;
  }

  .credit {
    margin: 8px 0 0;
  }

    .home-actions {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 14px;
    margin: 34px auto 20px;
    max-width: 680px;
  }

  .action-card {
    display: flex;
    align-items: center;
    gap: 13px;
    text-align: left;
    padding: 17px;
    border: 1px solid
      rgba(80, 60, 120, 0.1);
    border-radius: 18px;
    background: rgba(255, 255, 255, 0.85);
    box-shadow:
      0 8px 30px
      rgba(70, 50, 110, 0.07);
    transition:
      transform 0.2s ease,
      box-shadow 0.2s ease;
  }

  .action-card:hover {
    transform: translateY(-2px);
    box-shadow:
      0 12px 32px
      rgba(90, 60, 150, 0.12);
  }

  .action-icon {
    width: 42px;
    height: 42px;
    flex: 0 0 42px;
    display: grid;
    place-items: center;
    border-radius: 13px;
    background: #f4efff;
    font-size: 20px;
  }

  .action-content {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .action-content strong {
    color: #292235;
    font-size: 14px;
  }

  .action-content small {
    color: #81788d;
    font-size: 11px;
    line-height: 1.4;
  }

  .mode-row {
    display: flex;
    justify-content: center;
    flex-wrap: wrap;
    gap: 8px;
    margin: 12px auto 18px;
  }

  .mode-button {
    border: 1px solid
      rgba(70, 50, 110, 0.1);
    border-radius: 999px;
    padding: 8px 13px;
    background: #fff;
    color: #71687e;
    font-size: 12px;
    transition: 0.2s ease;
  }

  .mode-button.active {
    color: #6536c5;
    border-color:
      rgba(124, 58, 237, 0.28);
    background: #f6f1ff;
    box-shadow:
      0 4px 15px
      rgba(124, 58, 237, 0.1);
  }

  .suggestions {
    display: flex;
    justify-content: center;
    flex-wrap: wrap;
    gap: 8px;
    max-width: 760px;
    margin: 0 auto 20px;
  }

  .suggestion-button {
    border: 1px solid
      rgba(70, 50, 110, 0.09);
    border-radius: 999px;
    padding: 8px 12px;
    background: #fff;
    color: #62596d;
    font-size: 11px;
  }

  .suggestion-button span {
    margin-right: 5px;
    color: #7c3aed;
  }

  .suggestion-button:hover {
    border-color:
      rgba(124, 58, 237, 0.28);
    color: #6034bd;
  }
  .composer {
    width: min(760px, 100%);
    margin: 8px auto 0;
    display: flex;
    align-items: flex-end;
    gap: 8px;
    padding: 9px;
    border: 1px solid
      rgba(70, 50, 110, 0.12);
    border-radius: 20px;
    background: rgba(255, 255, 255, 0.96);
    box-shadow:
      0 10px 35px
      rgba(60, 40, 100, 0.09);
  }

  .composer textarea {
    flex: 1;
    min-width: 0;
    max-height: 150px;
    resize: none;
    overflow-y: auto;
    border: 0;
    outline: 0;
    padding: 9px 6px;
    background: transparent;
    color: #24202d;
    line-height: 1.45;
  }

  .composer textarea::placeholder {
    color: #9b94a3;
  }

  .icon-button,
  .send-button {
    flex: 0 0 auto;
    display: grid;
    place-items: center;
    border: 0;
    transition: 0.2s ease;
  }

  .icon-button {
    width: 38px;
    height: 38px;
    border-radius: 12px;
    background: #f5f1fb;
    color: #6d3dc8;
  }

  .icon-button svg {
    width: 19px;
    height: 19px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
  }

  .icon-button.listening {
    background: #eee3ff;
    box-shadow:
      0 0 0 4px
      rgba(124, 58, 237, 0.08);
  }

  .send-button {
    width: 38px;
    height: 38px;
    border-radius: 12px;
    background: #7040d2;
    color: #fff;
    font-size: 21px;
    line-height: 1;
  }

  .send-button:disabled,
  .icon-button:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .send-button:not(:disabled):hover {
    transform: translateY(-1px);
    box-shadow:
      0 5px 18px
      rgba(112, 64, 210, 0.25);
  }

  .composer-credit {
    margin: 9px 0 0;
    text-align: center;
  }  .chat-screen {
    position: relative;
    z-index: 1;
    width: min(850px, calc(100% - 24px));
    height: calc(100vh - 68px);
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    padding: 18px 0 12px;
  }

  .messages-container {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 8px 8px 20px;
    scroll-behavior: auto;
  }

  .message {
    display: flex;
    gap: 10px;
    margin: 0 auto 22px;
    max-width: 820px;
    animation: messageIn 0.2s ease;
  }

  .user-message {
    justify-content: flex-end;
  }

  .assistant-message {
    justify-content: flex-start;
  }

  .message-content {
    max-width: min(720px, 88%);
    color: #292531;
    font-size: 15px;
    line-height: 1.7;
  }

  .user-message .message-content {
    padding: 10px 15px;
    border-radius: 18px 18px 5px 18px;
    background: #f1ebff;
    color: #34294a;
  }

  .assistant-avatar {
    width: 30px;
    height: 30px;
    flex: 0 0 30px;
    display: grid;
    place-items: center;
    border-radius: 50%;
    color: #7442d8;
    background: #f4efff;
    box-shadow:
      0 0 14px
      rgba(124, 58, 237, 0.15);
  }

  .message-content p {
    margin: 0 0 9px;
  }

  .message-content p:last-child {
    margin-bottom: 0;
  }

  .message-content h2,
  .message-content h3,
  .message-content h4 {
    margin: 14px 0 7px;
    color: #241d31;
  }

  .message-content code {
    padding: 2px 5px;
    border-radius: 5px;
    background: #f3f0f6;
    font-size: 0.9em;
  }

  .message-content pre {
    overflow-x: auto;
    margin: 12px 0;
    padding: 13px;
    border-radius: 12px;
    background: #f5f3f7;
  }

  .message-content pre code {
    padding: 0;
    background: transparent;
  }  .activity-feed {
    display: flex;
    flex-direction: column;
    gap: 7px;
    margin: 0 0 12px;
    padding: 10px 12px;
    border: 1px solid rgba(124, 58, 237, 0.12);
    border-radius: 12px;
    background: rgba(248, 245, 255, 0.78);
    color: #746b80;
    font-size: 11px;
    line-height: 1.45;
  }

  .activity-item {
    display: flex;
    align-items: flex-start;
    gap: 8px;
  }

  .activity-mark {
    width: 7px;
    height: 7px;
    flex: 0 0 7px;
    margin-top: 4px;
    border-radius: 50%;
    background: #9b7be0;
    box-shadow: 0 0 8px rgba(124, 58, 237, 0.28);
  }

  .activity-mark.complete {
    background: #26996a;
    box-shadow: 0 0 8px rgba(38, 153, 106, 0.22);
  }

  .thinking {
    display: flex;
    align-items: center;
    gap: 5px;
    min-height: 24px;
  }

  .thinking span {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: #8a68c9;
    animation: thinkingDot 1.2s infinite ease-in-out;
  }

  .thinking span:nth-child(2) {
    animation-delay: 0.15s;
  }

  .thinking span:nth-child(3) {
    animation-delay: 0.3s;
  }

  .stop-button {
    display: block;
    margin: 0 auto 8px;
    padding: 7px 12px;
    border: 1px solid rgba(120, 80, 180, 0.16);
    border-radius: 999px;
    background: #fff;
    color: #7040c8;
    font-size: 11px;
  }

  .chat-hint {
    margin: 3px 0 8px;
    text-align: center;
    color: #aaa2b0;
    font-size: 10px;
  }

  .no-results {
    padding: 40px 10px;
    text-align: center;
    color: #99919f;
    font-size: 13px;
  }

  .error-message {
    width: min(760px, calc(100% - 24px));
    margin: 8px auto;
    padding: 9px 12px;
    border-radius: 10px;
    background: #fff3f3;
    color: #b44b4b;
    font-size: 12px;
    text-align: center;
  }

  .mode-description {
    width: min(760px, calc(100% - 24px));
    margin: 5px auto 12px;
    text-align: center;
    color: #9a929f;
    font-size: 10px;
  }

  @keyframes thinkingDot {
    0%,
    60%,
    100% {
      transform: translateY(0);
      opacity: 0.45;
    }

    30% {
      transform: translateY(-4px);
      opacity: 1;
    }
  }

  @keyframes messageIn {
    from {
      opacity: 0;
      transform: translateY(4px);
    }

    to {
      opacity: 1;
      transform: translateY(0);
    }
  }
  @media (max-width: 700px) {
    .topbar {
      height: 62px;
      padding: 0 13px;
    }

    .brand-text {
      font-size: 14px;
    }

    .new-chat-button {
      padding: 8px 10px;
      font-size: 11px;
    }

    .home-screen {
      width: min(100% - 20px, 600px);
      min-height: calc(100vh - 62px);
      padding: 42px 0 22px;
    }

    .hero-logo {
      width: 62px;
      height: 62px;
      font-size: 34px;
    }

    .hero h1 {
      font-size: 32px;
    }

    .home-actions {
      grid-template-columns: 1fr;
      margin-top: 27px;
    }

    .mode-row {
      gap: 6px;
    }

    .mode-button {
      padding: 7px 10px;
      font-size: 11px;
    }

    .suggestions {
      justify-content: flex-start;
    }

    .suggestion-button {
      font-size: 10px;
    }

    .chat-screen {
      width: calc(100% - 12px);
      height: calc(100vh - 62px);
      padding-top: 10px;
    }

    .messages-container {
      padding: 6px 4px 16px;
    }

    .message-content {
      max-width: 88%;
      font-size: 14px;
    }

    .composer {
      border-radius: 17px;
    }

    .composer textarea {
      font-size: 14px;
    }

    .mode-description {
      margin-bottom: 8px;
    }
  }
   @media (max-width: 430px) {
    .hero h1 {
      font-size: 29px;
    }

    .message-content {
      max-width: 91%;
    }

    .composer {
      padding: 7px;
    }

    .icon-button,
    .send-button {
      width: 35px;
      height: 35px;
    }
  }

  /* ORION visual response system v1 */
  .brand-text { color:#123a78; text-shadow:0 0 18px rgba(39,145,255,.24); }
  .brand-orbit,.hero-logo { color:#087eea; background:linear-gradient(135deg,#e9f6ff,#f1edff); box-shadow:0 0 30px rgba(24,137,255,.2); }
  .hero h1 span { color:#087eea; text-shadow:0 0 22px rgba(24,137,255,.2); }
  .action-card,.composer { border-color:rgba(35,125,220,.16); box-shadow:0 10px 34px rgba(21,82,150,.08); }
  .mode-button.active { color:#075fb9; border-color:rgba(15,126,235,.34); background:linear-gradient(135deg,#eaf6ff,#f4f0ff); }
  .send-button { background:linear-gradient(135deg,#087fe8,#6552db); box-shadow:0 5px 16px rgba(20,111,220,.22); }
  .icon-button { color:#0875d1; background:#edf6ff; }
  .assistant-avatar { color:#087eea; background:linear-gradient(135deg,#e7f5ff,#f2edff); }
  .message-content { color:#25344c; }
  .message-content .response-heading { display:flex; align-items:center; gap:9px; margin:20px 0 10px; padding:9px 12px; border-radius:12px; font-size:1.02em; line-height:1.4; font-weight:800; }
  .response-heading-main { color:#0758a6; background:linear-gradient(90deg,#e8f5ff,#f5f2ff); border-left:4px solid #1388ed; }
  .response-heading-blue { color:#096bbd; background:#edf7ff; border-left:4px solid #28a0ef; }
  .response-heading-violet { color:#6840b5; background:#f5f0ff; border-left:4px solid #9470e8; }
  .response-list { margin:8px 0 13px; padding-left:23px; }
  .response-list li { margin:6px 0; padding-left:3px; }
  .response-list li::marker { color:#1685df; font-weight:800; }
  .response-list-numbered li::marker { color:#7047ca; }
  .response-callout { margin:12px 0; padding:12px 14px; border-left:4px solid #13a0c9; border-radius:8px 13px 13px 8px; background:linear-gradient(100deg,#eaf8ff,#f3f0ff); color:#245276; }
  .response-table-wrap { width:100%; overflow-x:auto; margin:13px 0; border:1px solid #d9eaff; border-radius:12px; }
  .response-table { width:100%; border-collapse:collapse; min-width:280px; font-size:.9em; }
  .response-table th { padding:10px; text-align:left; color:#075ca8; background:#eaf5ff; }
  .response-table td { padding:9px 10px; border-top:1px solid #e5edf7; }
  .response-table tr:nth-child(even) td { background:#fafcff; }
  .response-code-card { margin:13px 0; overflow:hidden; border:1px solid #d7e6f8; border-radius:13px; background:#f6f9ff; }
  .response-code-label { padding:6px 12px; color:#176ab7; background:#e9f3ff; font-size:10px; font-weight:800; letter-spacing:.12em; }
  .message-content .response-code-card pre { margin:0; border-radius:0; background:#f6f9ff; color:#25344c; }
  .message-content code { color:#6945b6; background:#f1edfb; }
  .message-content a { color:#087bc9; text-decoration:underline; text-decoration-color:rgba(8,123,201,.35); text-underline-offset:3px; overflow-wrap:anywhere; }
  .message-content a:hover { color:#6545c5; text-decoration-color:currentColor; }
  .response-divider { height:1px; margin:17px 0; border:0; background:linear-gradient(90deg,transparent,#cbdff2,transparent); }
  .response-task-list { list-style:none; padding-left:2px; }
  .response-task-item { display:flex; align-items:flex-start; gap:9px; }
  .response-task-check { width:17px; height:17px; flex:0 0 17px; display:inline-grid; place-items:center; margin-top:2px; border:1.5px solid #9bb6d1; border-radius:5px; color:white; font-size:11px; }
  .response-task-check.checked { border-color:#1ca66b; background:#1ca66b; }
  .activity-feed { border-color:#d8eaff; background:linear-gradient(100deg,#f0f8ff,#f8f5ff); color:#52677f; }
  .thinking span { background:#1688e8; }
  @media (max-width:640px) {
    .home-screen { width:min(100% - 22px,560px); padding-top:30px; }
    .home-actions { gap:9px; margin-top:24px; }
    .action-card { padding:12px 10px; gap:9px; border-radius:15px; }
    .chat-screen { height:calc(100dvh - 62px); width:calc(100% - 12px); padding-top:10px; }
    .message-content { max-width:92%; font-size:14px; }
    .message-content .response-heading { margin-top:16px; padding:8px 10px; }
  }


  /* ORION search results cards v1 */
  .source-results { margin:16px 0 4px; padding:13px; border:1px solid #d9e9f8; border-radius:16px; background:linear-gradient(145deg,#f8fcff,#fbf9ff); }
  .source-results-heading { display:flex; align-items:center; gap:9px; margin-bottom:11px; }
  .source-results-icon { width:30px; height:30px; display:grid; place-items:center; border-radius:10px; background:#e8f4ff; color:#087bc9; font-size:17px; font-weight:800; }
  .source-results-heading div { display:flex; flex:1; flex-direction:column; gap:2px; }
  .source-results-heading strong { color:#173b63; font-size:12px; }
  .source-results-heading small { color:#8293a8; font-size:10px; }
  .source-count { min-width:22px; height:22px; display:grid; place-items:center; border-radius:999px; background:#eaf4ff; color:#187ac2; font-size:10px; font-weight:800; }
  .source-results-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; }
  .source-result-card { min-width:0; display:flex; flex-direction:column; gap:5px; padding:10px 11px; border:1px solid #e0ebf6; border-radius:12px; background:#fff; text-decoration:none!important; transition:border-color .18s ease,transform .18s ease,box-shadow .18s ease; }
  .source-result-card:hover { border-color:#acd3f3; transform:translateY(-1px); box-shadow:0 6px 16px rgba(30,105,170,.08); }
  .source-domain { overflow:hidden; color:#1680c9; font-size:9px; font-weight:800; letter-spacing:.04em; text-overflow:ellipsis; white-space:nowrap; }
  .source-result-card strong { display:-webkit-box; overflow:hidden; color:#263d59; font-size:11px; line-height:1.4; -webkit-box-orient:vertical; -webkit-line-clamp:2; }
  .source-open { color:#8295aa; font-size:9px; }
  @media(max-width:480px) { .source-results { padding:10px; } .source-results-grid { grid-template-columns:1fr; } .source-result-card { padding:9px 10px; } }

  /* ORION dashboard v2 - responsive glass interface */
  .orion-app { background: radial-gradient(ellipse at 50% -10%,rgba(28,145,255,.13),transparent 44%),radial-gradient(ellipse at 100% 45%,rgba(134,83,255,.08),transparent 36%),#f7fbff; }
  .home-dashboard { width:min(1000px,calc(100% - 36px)); padding:36px 0 calc(132px + env(safe-area-inset-bottom)); }
  /* Keep the home composer pinned to the bottom edge, like a native chat app. */
  .home-dashboard .dashboard-composer { position:fixed; z-index:30; left:50%; bottom:calc(38px + env(safe-area-inset-bottom)); transform:translateX(-50%); width:min(760px,calc(100% - 28px)); margin:0; }
  .home-dashboard > .composer-credit { display:none; }
  .home-dashboard .dashboard-footer { position:fixed; z-index:29; left:0; right:0; bottom:calc(5px + env(safe-area-inset-bottom)); justify-content:center; margin:0; padding:0 12px; border:0; background:transparent; text-align:center; }
  .home-dashboard .dashboard-footer span:first-child { display:none; }
  .home-dashboard .dashboard-footer span:last-child { color:#75869b; font-size:10px; white-space:nowrap; }
  .home-dashboard .dashboard-footer strong { color:#287bb7; }
  .dashboard-hero { text-align:center; padding:8px 12px 20px; }
  .hero-orbit { width:76px;height:76px;margin:0 auto 15px;display:grid;place-items:center;border-radius:26px;background:linear-gradient(145deg,#e5f5ff,#eeeaff);border:1px solid rgba(35,143,242,.22);box-shadow:0 0 0 7px rgba(40,145,245,.045),0 12px 34px rgba(45,117,208,.16); }
  .hero-orbit span { font-size:43px;color:#147de0;text-shadow:0 0 22px rgba(26,145,255,.55); }
  .dashboard-hero .namaste { color:#1879c8;font-size:11px;font-weight:800;letter-spacing:.18em; }
  .dashboard-hero h1 { margin:5px 0 0;font-size:clamp(32px,6vw,54px);letter-spacing:-.055em;color:#122c52; }
  .dashboard-hero h1 span { color:#1689e8;background:linear-gradient(90deg,#0788e9,#7955e8);background-clip:text;-webkit-background-clip:text;-webkit-text-fill-color:transparent; }
  .dashboard-hero .tagline { margin:10px 0 5px;color:#5d718b;font-size:15px; }
  .dashboard-hero .credit { color:#75869b;font-size:11px; }
  .dashboard-hero .credit strong { color:#087acb; }
  .dashboard-composer { width:min(760px,100%);margin:12px auto 0;padding:10px 11px 10px 15px;border:1px solid #cfe4f8;border-radius:22px;background:rgba(255,255,255,.94);box-shadow:0 12px 36px rgba(27,104,177,.12),0 0 0 5px rgba(42,145,229,.035); }
  .composer-spark { align-self:center;color:#278de2;font-size:22px; }
  .dashboard-composer textarea { font-size:15px; }
  .dashboard-composer .send-button { border-radius:15px; }
  .dashboard-section-heading { display:flex;align-items:flex-end;justify-content:space-between;gap:12px;margin:34px 2px 14px; }
  .dashboard-section-heading h2 { margin:4px 0 0;color:#17365c;font-size:19px;letter-spacing:-.025em; }
  .section-kicker { color:#2784c9;font-size:9px;font-weight:850;letter-spacing:.17em; }
  .online-pill { display:flex;align-items:center;gap:7px;padding:7px 11px;border:1px solid #d4efdf;border-radius:999px;background:#f0fff5;color:#25814d;font-size:10px;font-weight:750; }
  .online-pill i { width:7px;height:7px;border-radius:50%;background:#24bd70;box-shadow:0 0 9px #54db92; }
  .feature-grid { display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px; }
  .feature-tile { position:relative;min-height:132px;display:flex;flex-direction:column;align-items:flex-start;gap:7px;padding:16px;text-align:left;border:1px solid #deebf7;border-radius:19px;background:rgba(255,255,255,.9);box-shadow:0 7px 22px rgba(28,78,132,.055);transition:transform .2s ease,box-shadow .2s ease,border-color .2s ease; }
  .feature-tile:hover { transform:translateY(-3px);box-shadow:0 13px 28px rgba(31,99,167,.12);border-color:#b7d9f5; }
  .tile-icon { width:37px;height:37px;display:grid;place-items:center;border-radius:12px;background:#eaf5ff;color:#1685df;font-size:23px;font-weight:800; }
  .feature-tile strong { color:#19385d;font-size:14px; }
  .feature-tile small { color:#78899d;font-size:10px;line-height:1.4; }
  .tile-arrow { position:absolute;right:14px;top:16px;color:#8aa9c7;font-size:17px; }
  .tile-agent .tile-icon { color:#7654df;background:#f1edff; }
  .tile-memory .tile-icon { color:#0d9b91;background:#e8faf7; }
  .tile-study .tile-icon { color:#b87912;background:#fff6e5; }
  .tile-create .tile-icon { color:#d25c9a;background:#fff0f7; }
  .tile-work .tile-icon { color:#27885a;background:#eaf9ef; }
  .dashboard-bottom { display:grid;grid-template-columns:1.15fr .85fr;gap:14px;margin-top:18px; }
  .quick-prompts,.mode-panel { min-width:0;padding:14px 15px;border:1px solid #e0ebf6;border-radius:18px;background:rgba(255,255,255,.76); }
  .dashboard-section-heading.compact { margin:0 0 10px; }
  .dashboard-section-heading.compact h2 { font-size:15px; }
  .quick-prompts .suggestions { justify-content:flex-start;margin:0;gap:7px; }
  .quick-prompts .suggestion-button { padding:7px 10px;border-color:#e0eafa;background:#fafdff;font-size:10px; }
  .mode-panel .mode-row { justify-content:flex-start;margin:10px 0 0;gap:6px; }
  .mode-panel .mode-button { padding:7px 10px;font-size:10px; }
  .dashboard-footer { display:flex;justify-content:space-between;gap:12px;margin:24px 3px 0;padding-top:14px;border-top:1px solid #e2edf7;color:#8a9bad;font-size:10px; }
  .dashboard-footer span:first-child { color:#147acb;font-weight:850;letter-spacing:.12em; }
  .dashboard-footer strong { color:#287bb7; }
  @media(max-width:700px) {
    .home-dashboard { width:calc(100% - 24px);padding:25px 0 22px; }
    .dashboard-hero { padding-bottom:12px; }
    .hero-orbit { width:64px;height:64px;border-radius:22px; }
    .hero-orbit span { font-size:36px; }
    .dashboard-hero h1 { font-size:34px; }
    .dashboard-hero .tagline { font-size:12px; }
    .dashboard-composer { border-radius:18px; }
    .dashboard-section-heading { margin-top:26px; }
    .dashboard-section-heading h2 { font-size:17px; }
    .feature-grid { grid-template-columns:repeat(2,minmax(0,1fr));gap:9px; }
    .feature-tile { min-height:120px;padding:13px;border-radius:16px; }
    .feature-tile strong { font-size:13px; }
    .feature-tile small { font-size:9px; }
    .dashboard-bottom { grid-template-columns:1fr;gap:10px;margin-top:12px; }
    .quick-prompts,.mode-panel { padding:12px; }
    .dashboard-footer { flex-direction:column;align-items:center;text-align:center;margin-top:18px; }
  }
  @media(max-width:360px) {
    .home-dashboard { width:calc(100% - 18px); }
    .feature-grid { gap:7px; }
    .feature-tile { padding:11px; }
    .dashboard-hero h1 { font-size:30px; }
  }
  /* ORION AI unified home + conversation interface */
  .home-dashboard .dashboard-hero { padding:4px 10px 10px; }
  .home-dashboard .hero-orbit { width:58px;height:58px;margin-bottom:9px;border-radius:19px; }
  .home-dashboard .hero-orbit span { font-size:32px; }
  .home-dashboard .namaste { margin:7px 0 4px;letter-spacing:.12em;font-size:10px; }
  .home-dashboard .dashboard-hero h1 { font-size:clamp(27px,5vw,40px); }
  .home-dashboard .dashboard-hero .tagline { margin:7px 0 0;font-size:12px; }
  .home-dashboard .dashboard-section-heading { margin:17px 2px 9px; }
  .home-dashboard .dashboard-section-heading h2 { font-size:16px; }
  .home-dashboard .feature-grid { grid-template-columns:repeat(2,minmax(0,1fr));gap:9px; }
  .home-dashboard .feature-tile { min-height:80px;padding:8px 10px;gap:4px;border-radius:15px; }
  .home-dashboard .tile-icon { width:31px;height:31px;border-radius:10px;font-size:19px; }
  .home-dashboard .feature-tile strong { font-size:12px; }
  .home-dashboard .feature-tile small { font-size:9px;line-height:1.25; }
  .home-dashboard .tile-arrow { top:11px;right:11px;font-size:14px; }
  .home-dashboard .dashboard-footer { bottom:calc(7px + env(safe-area-inset-bottom)); }
  .home-dashboard .dashboard-footer span:first-child { display:inline; }
  .home-dashboard .dashboard-footer span:last-child { display:inline;color:#75869b;font-size:10px;white-space:nowrap; }
  .home-dashboard .dashboard-composer { bottom:calc(42px + env(safe-area-inset-bottom)); }
  .home-dashboard { padding-bottom:calc(148px + env(safe-area-inset-bottom)); }
  .chat-screen { padding-bottom:calc(42px + env(safe-area-inset-bottom)); }
  .message { animation:messageIn .24s ease-out both; }
  .user-message .message-content { border:1px solid rgba(42,139,235,.3);background:linear-gradient(135deg,rgba(231,244,255,.98),rgba(239,237,255,.96));box-shadow:0 5px 22px rgba(36,130,225,.12),0 0 0 1px rgba(70,155,240,.05); }
  .assistant-message .message-content { border:1px solid rgba(139,105,231,.25);background:linear-gradient(145deg,rgba(255,255,255,.98),rgba(247,244,255,.96));box-shadow:0 7px 25px rgba(113,80,205,.10),0 0 18px rgba(133,101,235,.06); }
  .assistant-message .assistant-avatar { border:1px solid rgba(80,151,239,.25);box-shadow:0 0 17px rgba(69,144,240,.22),0 0 24px rgba(144,91,235,.12); }
  .assistant-message .message-content h2,.assistant-message .message-content h3,.assistant-message .message-content h4 { text-shadow:0 0 15px rgba(125,92,220,.12); }
  .activity-feed { border-color:rgba(22,166,202,.3);background:linear-gradient(110deg,#effbff,#f4f0ff);box-shadow:0 0 18px rgba(35,167,210,.08); }
  .chat-search-button { box-shadow:0 4px 16px rgba(40,120,200,.10); }
  @media(max-width:700px) {
    .home-dashboard { padding-top:17px;padding-bottom:calc(148px + env(safe-area-inset-bottom)); }
    .home-dashboard .dashboard-hero { padding-bottom:8px; }
    .home-dashboard .hero-orbit { width:54px;height:54px; }
    .home-dashboard .dashboard-hero h1 { font-size:29px; }
    .home-dashboard .dashboard-hero .tagline { font-size:11px; }
    .home-dashboard .feature-tile { min-height:90px;padding:10px; }
    .home-dashboard .dashboard-composer { bottom:calc(42px + env(safe-area-inset-bottom)); }
    .home-dashboard .dashboard-footer { bottom:calc(7px + env(safe-area-inset-bottom)); }
    .chat-screen { padding-bottom:calc(48px + env(safe-area-inset-bottom)); }
  }


  .back-home-button { width:30px;height:34px;flex:0 0 30px;border:0;border-radius:10px;background:transparent;color:#235a91;font-size:31px;line-height:1; }
  .composer-tools-panel { display:flex;flex-wrap:wrap;gap:7px;width:min(760px,100%);margin:0 auto 8px;padding:9px;border:1px solid #dce8f7;border-radius:15px;background:rgba(255,255,255,.96);box-shadow:0 7px 20px rgba(42,102,165,.09); }
  .composer-tools-panel button { display:inline-flex;align-items:center;gap:6px;padding:7px 10px;border:1px solid #e2ebf7;border-radius:999px;background:#fff;color:#5f748d;font-size:11px; }
  .composer-auto-mode-note { align-self:center; padding:7px 10px; color:#66869b; font-size:11px; }
  .composer-tools-panel button.active { border-color:#a7cff2;background:#eef7ff;color:#176eb9;box-shadow:0 0 12px rgba(43,142,223,.12); }
  .composer-plus-button { width:36px;height:36px;flex:0 0 36px;border:1px solid #dce8f7;border-radius:50%;background:linear-gradient(135deg,#eef8ff,#f5f0ff);color:#187bc8;font-size:22px;line-height:1; }
  .thinking-pill { border-color:#c9dfff;background:#f1f8ff;color:#287cc5; }
  @media(max-width:700px) {
    .back-home-button { width:24px;flex-basis:24px;font-size:27px; }
  }

  /* Approved ORION mobile-app reference layout */
  .orion-app { min-height:100dvh;background:radial-gradient(ellipse at 12% 8%,rgba(126,91,255,.12),transparent 38%),radial-gradient(ellipse at 92% 78%,rgba(28,168,255,.11),transparent 40%),#f7faff; }
  .orion-topbar { position:sticky;top:0;z-index:20;height:72px;padding:0 16px;background:rgba(250,252,255,.92);backdrop-filter:blur(18px); }
  .brand-copy { display:flex;flex-direction:column;align-items:flex-start;gap:1px; }
  .brand-copy small { color:#77869b;font-size:10px;letter-spacing:0; }
  .brand-orbit { width:42px;height:42px;border:1px solid rgba(43,148,247,.28);background:linear-gradient(140deg,#dff3ff,#eee8ff);border-radius:50%;font-size:27px;color:#087eea;box-shadow:0 0 14px rgba(30,144,255,.35),0 0 27px rgba(133,91,237,.16); }
  .brand-text { color:#15478c;text-shadow:0 0 14px rgba(41,143,231,.22); }
  .mode-pill { padding:7px 10px;border:1px solid #dce8f5;border-radius:999px;background:#f6faff;color:#47729c;font-size:10px;font-weight:800;white-space:nowrap; }
  .mode-pill.agent,.agent-live-pill { border-color:#c5ecd9;background:#effcf5;color:#138655;box-shadow:0 0 14px rgba(31,191,119,.1); }
  .home-dashboard { width:min(1000px,calc(100% - 28px));padding:22px 0 calc(190px + env(safe-area-inset-bottom)); }
  .home-dashboard .dashboard-hero { padding:8px 10px 13px;text-align:center; }
  .home-dashboard .hero-orbit { width:66px;height:66px;margin-bottom:10px;border-radius:22px;box-shadow:0 0 0 7px rgba(40,145,245,.045),0 0 34px rgba(45,117,208,.21); }
  .home-dashboard .hero-orbit span { font-size:37px; }
  .home-dashboard .namaste { margin:8px 0 4px;color:#167dc9;font-size:11px;font-weight:850;letter-spacing:.14em; }
  .home-dashboard .dashboard-hero h1 { margin:4px 0;font-size:clamp(29px,5vw,43px);letter-spacing:-.05em; }
  .home-dashboard .dashboard-hero .tagline { max-width:520px;margin:7px auto 0;color:#62758c;font-size:12px;line-height:1.5; }
  .home-dashboard .dashboard-section-heading { margin:18px 2px 10px; }
  .home-dashboard .dashboard-section-heading h2 { font-size:17px; }
  .home-dashboard .online-pill { box-shadow:0 0 14px rgba(45,194,120,.12); }
  .home-dashboard .feature-grid { grid-template-columns:repeat(2,minmax(0,1fr));gap:10px; }
  .home-dashboard .feature-tile { min-height:84px;padding:9px 11px;gap:4px;border-radius:15px;border-color:rgba(166,197,229,.55);background:rgba(255,255,255,.9);box-shadow:0 7px 22px rgba(31,106,180,.07),0 0 14px rgba(80,139,234,.045); }
  .home-dashboard .tile-icon { width:29px;height:29px;border-radius:10px;box-shadow:0 0 11px currentColor;filter:saturate(1.08); }
  .home-dashboard .feature-tile strong { color:#19385d;font-size:11px; }
  .home-dashboard .feature-tile small { font-size:8px; }
  .home-dashboard .tile-arrow { right:12px;top:12px; }
  .home-quick-actions,.recent-chats { margin:14px 0 0;padding:13px 14px;border:1px solid rgba(177,201,228,.55);border-radius:19px;background:rgba(255,255,255,.78);box-shadow:0 7px 24px rgba(32,108,174,.055); }
  .home-section-title { display:flex;align-items:center;gap:8px;margin-bottom:10px;color:#173d68;font-size:13px; }
  .home-section-title > span { color:#258ce4;font-size:17px;text-shadow:0 0 12px rgba(38,145,230,.3); }
  .home-section-title button { margin-left:auto;border:0;background:transparent;color:#167bc9;font-size:10px;font-weight:750; }
  .quick-action-row { display:flex;flex-wrap:wrap;gap:7px; }
  .quick-action-row button { display:inline-flex;align-items:center;gap:6px;padding:8px 11px;border:1px solid #dce8f7;border-radius:999px;background:#fff;color:#526780;font-size:11px;font-weight:700;box-shadow:0 3px 12px rgba(48,120,191,.06); }
  .quick-action-row button span { color:#1f8ad9;font-size:13px; }
  .quick-action-row button:active,.recent-chat-row:active { transform:scale(.985); }
  .recent-chat-list { display:flex;flex-direction:column;gap:7px; }
  .recent-chat-row { display:flex;align-items:center;gap:10px;width:100%;padding:9px 10px;border:1px solid #e0eaf6;border-radius:14px;background:rgba(255,255,255,.94);text-align:left; }
  .recent-chat-icon { width:30px;height:30px;flex:0 0 30px;display:grid;place-items:center;border-radius:10px;background:#edf5ff;color:#287fd2;font-size:17px; }
  .recent-chat-copy { min-width:0;display:flex;flex:1;flex-direction:column;gap:3px; }
  .recent-chat-copy strong { overflow:hidden;color:#243e5c;font-size:11px;text-overflow:ellipsis;white-space:nowrap; }
  .recent-chat-copy small { color:#91a0b1;font-size:9px; }
  .recent-chat-arrow { color:#7b9cbd;font-size:19px; }
  .recent-chat-empty { margin:0;padding:8px 0;color:#8b9caf;font-size:11px; }
  .bottom-navigation { position:fixed;z-index:31;left:0;right:0;bottom:0;display:grid;grid-template-columns:repeat(5,1fr);padding:7px 8px calc(7px + env(safe-area-inset-bottom));border-top:1px solid rgba(187,207,229,.65);background:rgba(250,252,255,.95);backdrop-filter:blur(18px); }
  .bottom-navigation button { display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:0;padding:3px 0;border:0;border-radius:12px;background:transparent;color:#71839a;font-size:9px;font-weight:650; }
  .bottom-navigation button span { font-size:19px;line-height:1.1; }
  .bottom-navigation button.active { color:#087bd3;background:linear-gradient(135deg,#e7f5ff,#f0edff); }
  .home-dashboard .dashboard-composer { position:fixed;z-index:32;left:50%;bottom:calc(72px + env(safe-area-inset-bottom));transform:translateX(-50%);width:min(760px,calc(100% - 28px));margin:0;border:1px solid #cde4f8;border-radius:21px;background:rgba(255,255,255,.98);box-shadow:0 9px 28px rgba(24,112,186,.13); }
  .home-dashboard .dashboard-footer { display:none; }
  .home-dashboard .dashboard-footer span { color:#607d9d;font-size:10px;white-space:nowrap; }
  .home-dashboard .dashboard-footer strong { color:#166fb2; }
  .assistant-message { align-items:flex-start; }
  .assistant-message .assistant-avatar { width:34px;height:34px;flex:0 0 34px;border:1px solid rgba(80,151,239,.28);background:linear-gradient(135deg,#e4f5ff,#f0eaff);box-shadow:0 0 16px rgba(69,144,240,.22),0 0 24px rgba(144,91,235,.12); }
  .assistant-message .assistant-card { max-width:min(740px,calc(100% - 44px));padding:13px 15px;border:1px solid rgba(145,115,230,.26);border-radius:19px;background:linear-gradient(145deg,rgba(255,255,255,.98),rgba(247,244,255,.97));box-shadow:0 7px 25px rgba(113,80,205,.10),0 0 18px rgba(133,101,235,.07); }
  .assistant-message-heading { display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 10px;color:#1b4d8b;font-size:12px; }
  .assistant-message-heading strong { letter-spacing:.02em; }
  .agent-live-pill { padding:5px 8px;border:1px solid;border-radius:999px;font-size:9px;white-space:nowrap; }
  .user-message .message-content { max-width:min(560px,88%);border:1px solid rgba(42,139,235,.32);border-radius:20px 20px 6px 20px;background:linear-gradient(135deg,rgba(231,244,255,.98),rgba(239,237,255,.96));box-shadow:0 5px 22px rgba(36,130,225,.12); }
  .activity-feed { padding:12px 13px;margin:0 0 12px;border:1px solid rgba(58,167,207,.32);border-radius:16px;background:linear-gradient(110deg,#f0fbff,#f7f2ff);box-shadow:0 0 18px rgba(35,167,210,.08); }
  .activity-feed-heading { display:flex;align-items:center;gap:7px;margin-bottom:9px;color:#176fa7;font-size:11px;font-weight:850;letter-spacing:.02em; }
  .activity-feed-heading span { color:#8259dc;font-size:15px; }
  .activity-item { padding:4px 0;gap:9px;color:#596e84;font-size:11px;line-height:1.5; }
  .activity-mark.warning { background:#e6a13b;box-shadow:0 0 8px rgba(230,161,59,.25); }
  .message-content { overflow-wrap:anywhere; }
  .message-content p { line-height:1.65; }
  .chat-screen { height:calc(100dvh - 72px);padding-bottom:calc(8px + env(safe-area-inset-bottom)); }
  .chat-screen .composer-credit { margin:8px 0 0;padding-bottom:2px;color:#6f86a0;font-size:10px; }
  .chat-search-actions { margin-top:7px; }
  @media(max-width:700px) {
    .orion-topbar { height:68px;padding:0 10px; }
    .brand-orbit { width:36px;height:36px;font-size:24px; }
    .brand-text { font-size:14px; }
    .brand-copy small { font-size:8px; }
    .top-actions { gap:5px; }
    .top-button { width:34px;height:34px; }
    .new-chat-button { padding:8px 9px;font-size:10px; }
    .mode-pill { display:inline-flex;max-width:88px;overflow:hidden;padding:5px 7px;font-size:8px;text-overflow:ellipsis; }
    .home-dashboard { width:calc(100% - 24px);padding:15px 0 calc(180px + env(safe-area-inset-bottom)); }
    .home-dashboard .dashboard-hero { padding-bottom:8px; }
    .home-dashboard .hero-orbit { width:58px;height:58px; }
    .home-dashboard .dashboard-hero h1 { font-size:30px; }
    .home-dashboard .dashboard-hero .tagline { font-size:11px; }
    .home-dashboard .dashboard-section-heading { margin:13px 2px 8px; }
    .home-dashboard .feature-tile { min-height:78px;padding:8px 9px;gap:4px; }
    .home-quick-actions,.recent-chats { margin-top:11px;padding:11px 12px; }
    .home-dashboard .dashboard-composer { bottom:calc(68px + env(safe-area-inset-bottom)); }
    .home-dashboard .dashboard-footer { display:none; }
    .bottom-navigation { min-height:54px; }
    .chat-screen { width:calc(100% - 14px);height:calc(100dvh - 68px);padding-top:10px; }
    .assistant-message .assistant-card { padding:11px 12px; }
    .assistant-message .message-content { font-size:14px; }
    .user-message .message-content { font-size:14px; }
  }
  @media(max-width:380px) {
    .home-dashboard .dashboard-hero h1 { font-size:27px; }
    .home-dashboard .feature-grid { gap:7px; }
    .home-dashboard .feature-tile small { font-size:8px; }
    .new-chat-button { font-size:9px;padding:7px 8px; }
    .home-dashboard .dashboard-footer span { font-size:9px; }
  }



  /* Synthetic Agent progress UI styles removed; activity stays internal. */



  /* ORION cinematic public home: glowing hero, no private OS/AGI roadmap */
  .orion-cinematic-hero{position:relative;isolation:isolate;display:flex;align-items:center;justify-content:center;min-height:clamp(270px,39vw,390px);margin:4px 0 20px;overflow:hidden;border:1px solid rgba(95,190,255,.52);border-radius:26px;background:#06152d;box-shadow:0 12px 38px rgba(16,87,165,.2),0 0 24px rgba(20,145,255,.22),inset 0 0 28px rgba(53,151,255,.12)}
  .orion-hero-art,.orion-hero-shade{position:absolute;inset:0;z-index:-1}
  .orion-hero-art img{width:100%;height:100%;object-fit:cover;object-position:center}
  .orion-hero-shade{background:linear-gradient(90deg,rgba(3,12,29,.22),rgba(3,12,29,.08) 35%,rgba(3,12,29,.58) 100%),linear-gradient(0deg,rgba(2,10,25,.68),transparent 42%)}
  .orion-hero-copy{width:min(54%,560px);margin-left:auto;margin-right:5%;padding:26px 16px;text-align:center;color:#fff;text-shadow:0 2px 18px rgba(0,0,0,.8)}
  .orion-hero-mark{display:inline-grid;place-items:center;width:40px;height:40px;margin-bottom:8px;border:1px solid rgba(133,220,255,.8);border-radius:14px;color:#dff8ff;font-size:25px;box-shadow:0 0 14px #148dff,0 0 32px rgba(49,160,255,.75),inset 0 0 12px rgba(98,198,255,.3);animation:orionMarkPulse 3.2s ease-in-out infinite}
  .orion-hero-eyebrow{margin:0 0 6px;color:#c7ecff;font-size:10px;font-weight:850;letter-spacing:.22em}
  .orion-hero-copy h1{margin:0;color:#fff;font-size:clamp(38px,7vw,76px);font-weight:950;letter-spacing:-.065em;line-height:1.02;text-shadow:0 0 8px #fff,0 0 20px #138cff,0 0 42px rgba(27,143,255,.9)}
  .orion-hero-copy h1 span{display:inline-block;color:#c8f4ff;font-size:.62em;vertical-align:top;animation:orionStarPulse 2.5s ease-in-out infinite}
  .orion-hero-subtitle{margin:7px 0 0;color:#f1f8ff;font-size:clamp(15px,2.4vw,24px);font-weight:750;letter-spacing:.08em}
  .orion-hero-description{margin:10px 0 14px;color:#d3eaff;font-size:12px;letter-spacing:.04em}
  .orion-brand-pill{display:inline-flex;align-items:center;justify-content:center;padding:8px 22px;border:1px solid #67cfff;border-radius:999px;background:linear-gradient(110deg,rgba(12,54,112,.94),rgba(5,24,62,.94));color:#fff;font-size:13px;font-weight:850;box-shadow:0 0 10px #168fff,0 0 24px rgba(22,137,255,.55),inset 0 0 12px rgba(114,206,255,.2)}
  .orion-creator{margin:9px 0 0;color:#fff;font-size:11px;font-weight:750}
  .orion-hero-status{position:absolute;right:16px;top:15px;display:flex;align-items:center;gap:7px;padding:7px 11px;border:1px solid rgba(104,255,190,.55);border-radius:999px;background:rgba(3,37,42,.68);color:#b8ffe0;font-size:9px;font-weight:850;letter-spacing:.1em;box-shadow:0 0 16px rgba(35,245,159,.2)}
  .orion-hero-status i,.public-live-indicator i{width:7px;height:7px;border-radius:50%;background:#36f5a2;box-shadow:0 0 10px #36f5a2}
  .public-overview{margin:0 0 18px;padding:17px;border:1px solid rgba(127,184,235,.55);border-radius:21px;background:linear-gradient(145deg,rgba(255,255,255,.97),rgba(239,247,255,.96));box-shadow:0 8px 28px rgba(27,99,165,.09),0 0 18px rgba(56,151,235,.1)}
  .public-overview-heading{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:13px}
  .public-overview-heading h2{margin:3px 0 0;color:#153c6b;font-size:clamp(16px,2.5vw,21px);letter-spacing:-.025em}
  .public-live-indicator{display:flex;align-items:center;gap:7px;padding:6px 9px;border:1px solid #b6efd4;border-radius:999px;background:#edfff6;color:#128354;font-size:9px;font-weight:900;letter-spacing:.1em;box-shadow:0 0 13px rgba(33,190,125,.13)}
  .public-progress-track{height:4px;margin-bottom:14px;overflow:hidden;border-radius:99px;background:#dcecff;box-shadow:inset 0 1px 3px rgba(30,90,160,.12)}
  .public-progress-track span{display:block;width:100%;height:100%;border-radius:inherit;background:linear-gradient(90deg,#12b9ff,#477dff,#9c69ff,#17cfa0);background-size:200% 100%;animation:orionSpectrum 5s linear infinite;box-shadow:0 0 12px rgba(33,149,255,.7)}
  .public-capability-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px}
  .public-capability{position:relative;display:grid;grid-template-columns:34px 1fr;grid-template-rows:auto auto auto;align-items:center;column-gap:9px;min-width:0;padding:11px;border:1px solid rgba(165,198,231,.58);border-radius:15px;background:rgba(255,255,255,.88);box-shadow:0 5px 17px rgba(36,107,175,.07),0 0 12px rgba(54,146,231,.07);transition:transform .2s ease,box-shadow .2s ease,border-color .2s ease}
  .public-capability:hover{transform:translateY(-2px);border-color:#7dcaff;box-shadow:0 8px 22px rgba(36,126,205,.14),0 0 18px rgba(42,156,255,.2)}
  .public-capability>span{grid-row:1/4;display:grid;place-items:center;width:34px;height:34px;border-radius:11px;background:linear-gradient(135deg,#e4f6ff,#eeeaff);color:#087ed4;font-size:19px;text-shadow:0 0 12px #5dbdff;box-shadow:0 0 13px rgba(34,142,235,.22)}
  .public-capability strong{overflow:hidden;color:#1a3b61;font-size:11px;text-overflow:ellipsis;white-space:nowrap}
  .public-capability small{overflow:hidden;margin-top:3px;color:#71849a;font-size:9px;text-overflow:ellipsis;white-space:nowrap}
  .public-capability em{margin-top:5px;color:#13875b;font-size:8px;font-style:normal;font-weight:850}
  @keyframes orionMarkPulse{0%,100%{box-shadow:0 0 14px #148dff,0 0 25px rgba(49,160,255,.5)}50%{box-shadow:0 0 20px #54caff,0 0 42px rgba(49,160,255,.95)}}
  @keyframes orionStarPulse{0%,100%{opacity:.8;filter:drop-shadow(0 0 4px #68cfff)}50%{opacity:1;filter:drop-shadow(0 0 12px #68cfff)}}

  /* Compact home layout and ChatGPT-style history drawer */
  .history-toggle{width:36px;height:36px;flex:0 0 36px;display:grid;place-items:center;border:1px solid #dce9f7;border-radius:12px;background:#fff;color:#237ec2;font-size:19px;box-shadow:0 3px 12px rgba(35,112,180,.07)}
  .history-drawer-backdrop{position:fixed;inset:0;z-index:100;display:flex;background:rgba(12,30,52,.34);backdrop-filter:blur(3px)}
  .history-drawer{width:min(320px,86vw);height:100%;display:flex;flex-direction:column;padding:18px 13px calc(18px + env(safe-area-inset-bottom));border-right:1px solid #dce8f5;background:#f8fbff;box-shadow:12px 0 38px rgba(17,55,96,.18);animation:historyDrawerIn .2s ease-out}
  .history-drawer-head{display:flex;align-items:center;justify-content:space-between;padding:4px 5px 15px;color:#183b63;font-size:17px}
  .history-drawer-head button{width:32px;height:32px;border:0;border-radius:10px;background:#eaf3fc;color:#426b91;font-size:22px}
  .history-new-chat{width:100%;padding:11px 13px;border:1px solid #cfe2f5;border-radius:13px;background:#fff;color:#176eb6;text-align:left;font-weight:750}
  .history-drawer-list{display:flex;flex-direction:column;gap:6px;overflow-y:auto;margin-top:14px}
  .history-session{display:flex;align-items:center;gap:10px;width:100%;padding:10px;border:1px solid transparent;border-radius:12px;background:transparent;text-align:left}
  .history-session.active,.history-session:active{border-color:#cfe3f7;background:#eaf5ff}
  .history-session-icon{width:30px;height:30px;flex:0 0 30px;display:grid;place-items:center;border-radius:10px;background:#e8f2fc;color:#2685ca}
  .history-session>span:last-child{min-width:0;display:flex;flex-direction:column;gap:4px}
  .history-session strong{overflow:hidden;color:#294766;font-size:12px;text-overflow:ellipsis;white-space:nowrap}
  .history-session small,.history-empty{color:#8294a8;font-size:10px}
  .history-empty{padding:10px}
  @keyframes historyDrawerIn{from{opacity:.65;transform:translateX(-14px)}to{opacity:1;transform:translateX(0)}}

  .message{animation:orionMessageIn .22s ease-out both}
  .user-message{justify-content:flex-end}
  .user-message .message-content{position:relative;max-width:min(84%,620px);padding:12px 15px 8px;border:1px solid #c4e0f8;border-radius:18px 18px 5px 18px;background:linear-gradient(135deg,#eaf6ff,#f4f1ff);box-shadow:0 5px 16px rgba(36,119,190,.08)}
  .assistant-message{align-items:flex-start;gap:9px}
  .assistant-avatar{width:30px;height:30px;flex:0 0 30px;display:grid;place-items:center;border-radius:50%;font-size:19px;box-shadow:0 0 15px rgba(39,143,225,.2)}
  .assistant-message .message-content{position:relative;min-width:0;max-width:min(92%,760px);padding:13px 15px 8px;border:1px solid #d8e8f7;border-radius:17px;background:linear-gradient(145deg,#fff,#f8fbff);box-shadow:0 6px 20px rgba(30,89,145,.07)}
  .assistant-message-heading{display:flex;align-items:center;gap:8px;margin-bottom:9px;padding-bottom:8px;border-bottom:1px solid #e7f0f8;color:#174c7e;font-size:12px}
  .message-timestamp{margin-top:7px;color:#91a2b4;font-size:9px;text-align:right}
  .streaming-cursor{display:inline-block;width:6px;height:17px;margin-left:3px;vertical-align:-3px;border-radius:2px;background:#1686e5;animation:orionCursorBlink .85s steps(2,start) infinite}
  .thinking{display:flex;align-items:center;gap:5px;min-height:22px}
  .thinking span{width:6px;height:6px;border-radius:50%;background:#1686e5;animation:orionThinking 1s ease-in-out infinite}
  .thinking span:nth-child(2){animation-delay:.15s}.thinking span:nth-child(3){animation-delay:.3s}
  @keyframes orionCursorBlink{to{opacity:0}}
  @keyframes orionThinking{0%,60%,100%{opacity:.35;transform:translateY(0)}30%{opacity:1;transform:translateY(-4px)}}
  @keyframes orionMessageIn{from{opacity:0;transform:translateY(7px)}to{opacity:1;transform:translateY(0)}}

  /* Supplied reference: compact welcome, three-column cards and in-flow composer */
  .orion-reference-hero{position:relative;display:flex;align-items:center;min-height:190px;margin:8px 0 18px;padding:18px;overflow:hidden;border:1px solid #d7e9f8;border-radius:22px;background:linear-gradient(115deg,#fff,#f3f9ff 64%,#e8f4ff);box-shadow:0 8px 24px rgba(28,105,170,.09)}
  .orion-reference-copy{position:relative;z-index:1;width:70%;text-align:left}
  .orion-reference-copy .orion-hero-eyebrow{margin:0 0 8px;color:#1677bd;font-size:13px;letter-spacing:.08em}
  .orion-reference-copy h1{margin:0;color:#173e70;font-size:clamp(22px,5.5vw,34px);line-height:1.08;font-weight:900;letter-spacing:-.04em}
  .orion-reference-copy h1 span{display:block;color:#155ca4}
  .orion-reference-copy .orion-hero-subtitle{margin:6px 0;color:#1d3554;font-size:14px;letter-spacing:0}
  .orion-reference-copy .orion-hero-description{max-width:230px;margin:8px 0 0;color:#526b86;font-size:11px;line-height:1.4}
  .orion-reference-robot{position:absolute;right:3px;bottom:5px;width:34%;max-width:150px;height:88%;object-fit:contain;object-position:center bottom;filter:drop-shadow(0 8px 14px rgba(27,125,210,.24))}
  .home-dashboard .feature-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
  .home-dashboard .feature-tile{min-height:96px;padding:10px 7px;align-items:center;text-align:center}
  .home-dashboard .feature-tile small{font-size:9px;line-height:1.25}
  .home-dashboard .tile-arrow{display:none}
  .home-dashboard .dashboard-composer{position:relative;left:auto;bottom:auto;transform:none;width:100%;margin:14px 0 8px}
  .home-dashboard{padding-bottom:calc(100px + env(safe-area-inset-bottom))}
  .home-dashboard .dashboard-footer{display:flex;justify-content:center;margin:8px 0 0;padding:8px 0;border:0;text-align:center}
  @media(max-width:700px){
    .home-dashboard{width:calc(100% - 24px);padding:14px 0 calc(96px + env(safe-area-inset-bottom))}
    .orion-reference-hero{min-height:175px;margin:6px 0 15px;padding:15px 13px;border-radius:19px}
    .orion-reference-copy{width:72%}
    .orion-reference-copy .orion-hero-eyebrow{font-size:11px}
    .orion-reference-copy h1{font-size:25px}
    .orion-reference-copy .orion-hero-subtitle{font-size:12px}
    .orion-reference-copy .orion-hero-description{font-size:10px}
    .orion-reference-robot{width:35%;right:0;max-width:128px}
    .home-dashboard .dashboard-section-heading{margin:12px 2px 10px}
    .home-dashboard .dashboard-section-heading h2{font-size:18px}
    .home-dashboard .feature-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
    .home-dashboard .feature-tile{min-height:90px;padding:9px 5px;border-radius:14px}
    .home-dashboard .tile-icon{width:32px;height:32px;margin:0 auto 3px}
    .home-dashboard .feature-tile strong{font-size:11px}
    .home-dashboard .feature-tile small{font-size:8px}
    .home-dashboard .dashboard-composer{position:relative;left:auto;bottom:auto;transform:none;width:100%;margin:14px 0 8px}
    .home-dashboard .dashboard-footer{display:flex;margin:6px 0 0;padding:7px 0;font-size:9px}
    .home-dashboard .dashboard-footer span:last-child{white-space:normal}
  }

  @media(max-width:700px){.assistant-message .message-content{max-width:calc(100% - 39px);padding:11px 12px 7px}.user-message .message-content{max-width:88%}.assistant-avatar{width:27px;height:27px;flex-basis:27px}}


  .history-search{display:flex;align-items:center;gap:9px;margin-top:12px;padding:10px 12px;border:1px solid #d5e4f4;border-radius:13px;background:#fff;color:#6c829b}
  .history-search input{width:100%;min-width:0;border:0;outline:0;background:transparent;color:#244563;font-size:13px}
  .history-session{padding:6px 8px;gap:4px}
  .history-session-open{display:flex;align-items:center;gap:9px;min-width:0;flex:1;border:0;background:transparent;text-align:left}
  .history-session-open>span:last-child{min-width:0;display:flex;flex-direction:column;gap:4px}
  .history-pin{width:30px;height:30px;flex:0 0 30px;border:0;border-radius:9px;background:transparent;color:#91a3b6}
  .history-pin.pinned{background:#e4f2ff;color:#087bd1}
  .history-pinned-label{padding:12px 8px 4px;color:#8196aa;font-size:10px;font-weight:800;letter-spacing:.12em}
  .history-drawer-bottom{display:flex;flex-direction:column;gap:14px;margin-top:auto;padding:18px 10px 6px;border-top:1px solid #e0eaf4;color:#4c6681;font-size:12px;font-weight:650}
  .history-footer-action{padding:0;border:0;background:transparent;color:inherit;text-align:left;font:inherit;cursor:pointer}
  .orion-modal-backdrop{position:fixed;inset:0;z-index:1000;display:grid;place-items:center;padding:18px;background:rgba(3,18,39,.48);backdrop-filter:blur(7px)}
  .orion-modal{width:min(100%,460px);max-height:min(82vh,680px);overflow:auto;padding:22px;border:1px solid #b9dafa;border-radius:22px;background:#fff;box-shadow:0 22px 70px rgba(4,39,78,.28);color:#173b60}
  .orion-modal-head{display:flex;align-items:flex-start;justify-content:space-between;margin-bottom:18px}
  .orion-modal-head small{color:#1688d8;font-size:10px;font-weight:800;letter-spacing:.16em}
  .orion-modal-head h2{margin:5px 0 0;font-size:24px}
  .orion-modal-head>button{width:34px;height:34px;border:0;border-radius:11px;background:#eef6ff;color:#315b80;font-size:23px;cursor:pointer}
  .orion-setting-row{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:15px 0;border-top:1px solid #e4eef8}
  .orion-setting-row strong,.orion-help-item strong{font-size:14px}
  .orion-setting-row p,.orion-help-item p{margin:5px 0 0;color:#617b94;font-size:12px;line-height:1.55}
  .orion-switch{width:46px;height:27px;flex:0 0 46px;padding:3px;border:0;border-radius:99px;background:#c7d4e1;cursor:pointer;transition:background .18s}
  .orion-switch span{display:block;width:21px;height:21px;border-radius:50%;background:#fff;box-shadow:0 1px 4px #678;transition:transform .18s}
  .orion-switch.active{background:#1688d8}.orion-switch.active span{transform:translateX(19px)}
  .orion-modal-note{margin:15px 0 0;color:#8194a8;font-size:11px;line-height:1.5}
  .orion-help-item{padding:13px 0;border-top:1px solid #e4eef8}
  .orion-feedback-link{display:inline-flex;margin-top:12px;padding:11px 15px;border-radius:12px;background:#087bc3;color:#fff;text-decoration:none;font-size:13px;font-weight:700}
  .orion-compact-chat .message{margin-bottom:7px!important}.orion-compact-chat .assistant-message .message-content{padding-top:9px;padding-bottom:8px}
  @media(prefers-reduced-motion:reduce){.orion-switch,.orion-switch span{transition:none}}
  .assistant-card{border:1px solid #d8e8f7;border-radius:18px;background:linear-gradient(145deg,#fff,#f8fbff);box-shadow:0 7px 22px rgba(25,89,150,.07)}
  .user-message .message-content{border:1px solid #c6e1fa;border-radius:18px 18px 5px 18px;background:linear-gradient(135deg,#eaf6ff,#f5f1ff);padding:12px 15px}
  .assistant-message .message-content{padding:14px 16px}
  .source-results{margin-top:14px;padding-top:12px;border-top:1px solid #e0edf8}
  .source-result-card{border:1px solid #d7e7f7;border-radius:12px;background:#fff}
  @media(max-width:700px){.feature-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:9px}.home-dashboard .feature-tile{min-height:94px;padding:9px 7px;align-items:center;text-align:center}.home-dashboard .feature-tile strong{font-size:11px}.home-dashboard .feature-tile small{font-size:8px;line-height:1.25}.home-dashboard .tile-arrow{display:none}.history-drawer{width:min(340px,88vw)}.orion-topbar .brand-copy small{display:none}.orion-topbar .top-actions{gap:4px}.orion-topbar .new-chat-button{padding:7px 8px;font-size:10px}.chat-screen{padding-bottom:12px}}

  @media(max-width:700px){.history-toggle{width:32px;height:32px;flex-basis:32px}.orion-topbar{gap:5px}.home-dashboard .feature-tile{min-height:76px}.home-dashboard .tile-icon{width:27px;height:27px}/* Composer stays in normal flow; no legacy fixed bottom offset. */}

  @keyframes orionSpectrum{to{background-position:200% 0}}
  @media(max-width:700px){.orion-cinematic-hero{min-height:280px;margin:0 0 14px;border-radius:21px}.orion-hero-art img{object-position:38% center}.orion-hero-shade{background:linear-gradient(90deg,rgba(3,12,29,.08),rgba(3,12,29,.5) 35%,rgba(3,12,29,.82) 100%),linear-gradient(0deg,rgba(2,10,25,.68),transparent 48%)}.orion-hero-copy{width:64%;margin-right:2%;padding:26px 7px}.orion-hero-copy h1{font-size:clamp(34px,10vw,48px)}.orion-hero-subtitle{font-size:14px}.orion-hero-description{font-size:10px}.orion-brand-pill{padding:7px 13px;font-size:11px}.orion-creator{font-size:10px}.orion-hero-status{top:10px;right:10px;padding:6px 8px;font-size:8px}.public-overview{padding:13px;border-radius:18px}.public-capability-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}.public-capability{padding:9px;grid-template-columns:30px 1fr;column-gap:7px}.public-capability>span{width:30px;height:30px;font-size:17px}.public-capability strong{font-size:10px}.public-capability small{font-size:8px}}
  @media(prefers-reduced-motion:reduce){.orion-hero-mark,.orion-hero-copy h1 span,.public-progress-track span{animation:none!important}.public-capability{transition:none}}

  /* ORION poster-inspired live app skin: preserve the existing working app flows. */
  .orion-app{background:radial-gradient(ellipse at 50% -18%,rgba(26,137,255,.16),transparent 48%),linear-gradient(180deg,#f4f9ff 0%,#edf5ff 52%,#f8fbff 100%)}
  .orion-topbar{background:linear-gradient(105deg,#061a39 0%,#082d5c 52%,#061a39 100%);border-bottom:1px solid rgba(88,190,255,.55);box-shadow:0 5px 24px rgba(0,69,143,.22),0 0 22px rgba(16,137,255,.16)}
  .orion-topbar .brand-text{color:#fff;text-shadow:0 0 7px #fff,0 0 16px #138cff,0 0 28px rgba(26,148,255,.9)}
  .orion-topbar .brand-copy small{color:#c9e9ff}
  .orion-topbar .brand-orbit{color:#dff7ff;text-shadow:0 0 9px #fff,0 0 22px #168dff}
  .orion-topbar .history-toggle,.orion-topbar .top-button{border-color:rgba(119,202,255,.5);background:rgba(255,255,255,.1);color:#e8f7ff;box-shadow:0 0 14px rgba(31,151,255,.18)}
  .orion-topbar .new-chat-button{border:1px solid #6bcaff;background:linear-gradient(110deg,#0876c8,#1749a5);color:#fff;box-shadow:0 0 13px rgba(25,143,255,.45)}
  .home-dashboard{max-width:980px}
  .orion-reference-hero{min-height:205px;border:1px solid rgba(74,174,255,.75);background:radial-gradient(ellipse at 82% 45%,rgba(16,128,235,.28),transparent 40%),linear-gradient(112deg,#061b3c 0%,#0a3971 55%,#061b3c 100%);box-shadow:0 9px 30px rgba(3,61,125,.2),0 0 23px rgba(25,142,255,.22),inset 0 0 28px rgba(64,170,255,.12)}
  .orion-reference-copy .orion-hero-eyebrow{color:#9de5ff;text-shadow:0 0 10px rgba(40,174,255,.8)}
  .orion-reference-copy h1,.orion-reference-copy h1 span{color:#fff;text-shadow:0 0 8px #fff,0 0 18px #148fff,0 0 32px rgba(20,140,255,.85)}
  .orion-reference-copy .orion-hero-subtitle{color:#d5f0ff}
  .orion-reference-copy .orion-hero-description{color:#b9dfff}
  .orion-reference-robot{filter:drop-shadow(0 0 13px rgba(38,168,255,.72)) drop-shadow(0 8px 14px rgba(27,125,210,.24))}
  .dashboard-section-heading h2{color:#123d70}
  .dashboard-section-heading .section-kicker{color:#1688d8;letter-spacing:.16em}
  .home-dashboard .feature-tile{border:1px solid rgba(90,166,226,.42);background:linear-gradient(145deg,#fff,#f1f8ff);box-shadow:0 5px 18px rgba(19,96,163,.08),0 0 13px rgba(43,147,232,.08);transition:transform .18s ease,border-color .18s ease,box-shadow .18s ease}
  .home-dashboard .feature-tile:active,.home-dashboard .feature-tile:hover{transform:translateY(-2px);border-color:#5bbcff;box-shadow:0 8px 22px rgba(19,96,163,.14),0 0 18px rgba(43,147,232,.2)}
  .home-dashboard .tile-icon{box-shadow:0 0 14px rgba(31,145,235,.2);text-shadow:0 0 9px rgba(24,142,255,.65)}
  .home-dashboard .dashboard-composer{border:1px solid rgba(63,155,226,.55);box-shadow:0 7px 22px rgba(23,111,181,.12),0 0 16px rgba(32,148,235,.12)}
  .home-dashboard .dashboard-footer{color:#174c7c}
  .home-dashboard .dashboard-footer strong{color:#087bc3;text-shadow:0 0 9px rgba(25,151,245,.22)}
  .home-dashboard .bottom-navigation{border:1px solid rgba(110,179,232,.38);box-shadow:0 -5px 22px rgba(20,91,153,.1)}
  @media(max-width:700px){
    .orion-reference-hero{min-height:166px}
    .home-dashboard .feature-tile{min-height:82px}
    .home-dashboard .dashboard-composer{position:relative;left:auto;bottom:auto;transform:none;margin:13px 0 8px}
    .home-dashboard{padding-bottom:calc(88px + env(safe-area-inset-bottom))}
  }
  @media(prefers-reduced-motion:reduce){.home-dashboard .feature-tile{transition:none}}


  /* ORION neon companion skin: compact hidden drawer, expandable navigation and chat controls. */
  .orion-app{color:#eef7ff;background:radial-gradient(ellipse at 50% -12%,rgba(19,112,224,.25),transparent 46%),radial-gradient(ellipse at 10% 42%,rgba(24,67,153,.2),transparent 42%),linear-gradient(180deg,#020b1d 0%,#04142c 56%,#020918 100%)}
  .orion-topbar{background:linear-gradient(105deg,rgba(2,13,34,.96),rgba(5,31,69,.96),rgba(2,13,34,.96));border-bottom:1px solid rgba(75,178,255,.48);box-shadow:0 5px 25px rgba(0,90,190,.22)}
  .orion-topbar .brand-text{color:#f3fbff;text-shadow:0 0 8px #fff,0 0 18px #168dff,0 0 32px rgba(26,148,255,.9)}
  .orion-topbar .brand-copy small{color:#c5e8ff}
  .orion-topbar .brand-orbit{border-color:#4cbaff;background:linear-gradient(145deg,#071b42,#103a76);color:#e6faff;box-shadow:0 0 15px #087fe8,0 0 28px rgba(35,151,255,.5)}
  .orion-topbar .history-toggle{border-color:#57c5ff;background:rgba(3,22,54,.9);color:#effaff;box-shadow:0 0 12px rgba(25,145,255,.5),inset 0 0 12px rgba(42,151,255,.15)}
  .orion-topbar .top-button{border-color:rgba(119,202,255,.5);background:rgba(255,255,255,.08);color:#e8f7ff}
  .orion-topbar .new-chat-button{border:1px solid #6bcaff;background:linear-gradient(110deg,#0876c8,#1749a5);color:#fff;box-shadow:0 0 13px rgba(25,143,255,.45)}
  .home-dashboard{max-width:1040px}
  .orion-reference-hero{min-height:clamp(220px,34vw,330px);border:1px solid rgba(74,174,255,.75);background:radial-gradient(ellipse at 20% 45%,rgba(14,133,242,.28),transparent 45%),linear-gradient(112deg,#061b3c 0%,#0a3971 55%,#061b3c 100%);box-shadow:0 9px 30px rgba(3,61,125,.25),0 0 23px rgba(25,142,255,.28),inset 0 0 28px rgba(64,170,255,.12)}
  .orion-reference-copy .orion-hero-eyebrow{color:#9de5ff;text-shadow:0 0 10px rgba(40,174,255,.8)}
  .orion-reference-copy h1,.orion-reference-copy h1 span{color:#fff;text-shadow:0 0 8px #fff,0 0 18px #148fff,0 0 32px rgba(20,140,255,.85)}
  .orion-reference-copy .orion-hero-subtitle{color:#d5f0ff}.orion-reference-copy .orion-hero-description{color:#b9dfff}
  .orion-reference-robot{width:42%;max-width:240px;filter:drop-shadow(0 0 16px rgba(38,168,255,.8))}
  .dashboard-section-heading h2{color:#e8f6ff}.dashboard-section-heading .section-kicker{color:#5dcaff;letter-spacing:.16em}
  .home-dashboard .feature-tile{border:1px solid rgba(55,174,255,.72);background:linear-gradient(145deg,rgba(3,29,65,.96),rgba(5,16,43,.98));box-shadow:0 5px 18px rgba(0,96,190,.2),0 0 13px rgba(43,147,232,.16),inset 0 0 18px rgba(29,123,220,.12);transition:transform .18s ease,border-color .18s ease,box-shadow .18s ease}
  .home-dashboard .feature-tile strong{color:#f2f9ff}.home-dashboard .feature-tile small{color:#b9d9f4}
  .home-dashboard .feature-tile:active,.home-dashboard .feature-tile:hover{transform:translateY(-2px);border-color:#9be7ff;box-shadow:0 8px 24px rgba(19,128,230,.25),0 0 20px rgba(43,147,232,.32)}
  .home-dashboard .tile-icon{box-shadow:0 0 14px rgba(31,145,235,.35);text-shadow:0 0 9px rgba(24,142,255,.9)}
  .home-dashboard .dashboard-composer{border:1px solid #47baff;background:linear-gradient(110deg,rgba(4,27,62,.98),rgba(7,33,78,.98));box-shadow:0 7px 22px rgba(0,85,180,.28),0 0 18px rgba(32,148,235,.35)}
  .home-dashboard .dashboard-composer textarea{color:#f5fbff}.home-dashboard .dashboard-composer textarea::placeholder{color:#9db9d8}
  .home-dashboard .dashboard-footer{color:#c6e8ff}.home-dashboard .dashboard-footer strong{color:#e9faff;text-shadow:0 0 10px #168dff}
  .home-dashboard .bottom-navigation{border:1px solid rgba(80,177,255,.5);background:rgba(3,18,43,.95);box-shadow:0 -5px 22px rgba(0,91,177,.25)}
  .history-toggle{border-radius:13px}
  .history-drawer-backdrop{background:rgba(0,5,18,.7);backdrop-filter:blur(8px)}
  .history-drawer{width:min(340px,88vw);border-right:1px solid rgba(81,190,255,.72);background:linear-gradient(180deg,#061a3a 0%,#07132e 100%);box-shadow:12px 0 42px rgba(0,110,255,.25),inset -1px 0 rgba(120,207,255,.12);color:#eaf7ff}
  .history-drawer-head{color:#f2fbff;border-bottom:1px solid rgba(93,176,244,.2)}
  .history-drawer-head button{background:rgba(38,116,204,.22);color:#eaf8ff}
  .drawer-brand-mark{display:inline-grid;place-items:center;width:32px;height:32px;margin-right:7px;border:1px solid #49baff;border-radius:50%;color:#e9faff;text-shadow:0 0 12px #168dff;box-shadow:0 0 13px rgba(28,151,255,.55)}
  .history-new-chat{margin-top:12px;border:1px solid #49baff;background:linear-gradient(110deg,#0b4d9d,#162c73);color:#fff;box-shadow:0 0 14px rgba(26,145,255,.24)}
  .drawer-navigation{display:grid;gap:5px;margin:14px 0;padding-bottom:14px;border-bottom:1px solid rgba(105,179,240,.22)}
  .drawer-navigation button{display:flex;align-items:center;gap:12px;padding:10px 12px;border:1px solid transparent;border-radius:12px;background:transparent;color:#d7edff;text-align:left;font-size:17px}
  .drawer-navigation button span{font-size:13px;font-weight:700}
  .drawer-navigation button.active,.drawer-navigation button:focus-visible{border-color:#5f9dff;background:linear-gradient(100deg,rgba(74,68,224,.5),rgba(17,112,210,.25));box-shadow:0 0 14px rgba(60,123,255,.22)}
  .drawer-history-title{display:flex;align-items:center;justify-content:space-between;color:#e8f7ff;font-size:13px;font-weight:800}
  .drawer-history-title span{color:#9cc9ee;font-size:11px}
  .history-search{border-color:rgba(105,183,246,.5);background:rgba(4,22,51,.9);color:#b9dfff}
  .history-search input{color:#f4faff}.history-search input::placeholder{color:#8baacb}
  .history-drawer-list{gap:5px;min-height:70px}
  .history-session{border:1px solid transparent;border-radius:10px}
  .history-session.active,.history-session:active{border-color:rgba(86,179,255,.55);background:rgba(30,103,187,.25)}
  .history-session-icon{background:rgba(29,113,194,.28);color:#8edaff}
  .history-session strong{color:#eaf6ff}.history-session small,.history-empty{color:#94b5d6}
  .history-pin{color:#9dc7e8}.history-pin.pinned{background:rgba(28,119,205,.3);color:#8de0ff}
  .history-delete{width:30px;height:30px;flex:0 0 30px;border:1px solid rgba(255,102,126,.35);border-radius:9px;background:rgba(150,31,57,.2);color:#ff8296;font-size:16px}
  .history-delete:hover{background:rgba(190,36,65,.4);color:#fff}
  .history-delete-all{width:100%;margin-top:10px;padding:10px;border:1px solid rgba(255,93,119,.75);border-radius:12px;background:linear-gradient(100deg,rgba(125,22,53,.7),rgba(74,24,58,.85));color:#ffe9ef;font-weight:800}
  .history-delete-all:disabled{opacity:.4}
  .history-drawer-bottom{border-color:rgba(105,179,240,.22);color:#9bbbd9}.history-drawer-bottom strong{color:#c8edff;text-shadow:0 0 10px #168dff}
  .assistant-message .message-content,.assistant-card{border-color:rgba(76,165,255,.3);background:linear-gradient(145deg,#071b39,#0a1d3e);color:#eaf5ff}
  .assistant-message-heading{color:#9edcff}.assistant-message .message-content p,.assistant-message .message-content li{color:#e7f3ff}
  .user-message .message-content{border-color:rgba(69,163,255,.55);background:linear-gradient(135deg,#0b3970,#1b2866);color:#fff}
  .chat-screen{color:#eaf5ff}
  @media(max-width:700px){.orion-reference-hero{min-height:190px}.orion-reference-robot{width:40%;max-width:155px}.history-drawer{width:min(340px,88vw)}.home-dashboard .feature-tile{min-height:84px}}
  @media(prefers-reduced-motion:reduce){.home-dashboard .feature-tile{transition:none}}

  /* Clean conversational composer: taller multiline input, no fake activity dashboard. */
  .composer textarea {
    min-height: 44px;
    max-height: 220px;
    line-height: 1.5;
    resize: none;
    overflow-y: auto;
    padding-top: 10px;
    padding-bottom: 10px;
  }
  .chat-composer, .dashboard-composer {
    align-items: flex-end;
    min-height: 62px;
    padding-top: 8px;
    padding-bottom: 8px;
  }
  .assistant-message-heading {
    border-bottom: 0;
    padding-bottom: 0;
    margin-bottom: 5px;
  }




  /* ORION Origin Light Glass — luminous blue/pearl atmosphere and optical translucent UI. */
  .orion-app{
    position:relative;isolation:isolate;overflow-x:clip;
    color:#17334c;
    background:
      radial-gradient(ellipse at 8% 6%,rgba(255,255,255,.98),transparent 38%),
      radial-gradient(ellipse at 92% 18%,rgba(180,224,246,.76),transparent 38%),
      radial-gradient(ellipse at 70% 88%,rgba(191,225,235,.70),transparent 42%),
      linear-gradient(145deg,#eaf6ff 0%,#d8edfb 34%,#e9f3f7 66%,#d6e9f2 100%);
  }
  .orion-app::before{
    content:"";position:fixed;z-index:-1;inset:-18%;pointer-events:none;
    background:
      radial-gradient(ellipse at 24% 26%,rgba(255,255,255,.88),transparent 28%),
      radial-gradient(ellipse at 76% 42%,rgba(125,196,231,.32),transparent 34%),
      radial-gradient(ellipse at 48% 82%,rgba(255,255,255,.55),transparent 32%);
    filter:blur(38px);animation:orionLightRefraction 24s ease-in-out infinite alternate;
  }

  /* Translucent top controls with a visible light source and fine glass rim. */
  .orion-topbar{
    background:rgba(239,248,255,.58);
    border-bottom:1px solid rgba(255,255,255,.78);
    box-shadow:0 8px 26px rgba(62,113,148,.10),inset 0 1px rgba(255,255,255,.92);
    -webkit-backdrop-filter:blur(30px) saturate(185%);
    backdrop-filter:blur(30px) saturate(185%);
  }
  .orion-topbar .brand-text{color:#183b59;text-shadow:0 1px 0 rgba(255,255,255,.8)}
  .orion-topbar .brand-copy small{color:#52748d}
  .orion-topbar .brand-orbit{
    border:1px solid rgba(255,255,255,.94);
    background:radial-gradient(circle at 28% 18%,#fff,rgba(219,242,255,.82) 45%,rgba(157,206,232,.48));
    color:#397da8;
    box-shadow:inset 0 1.5px 1px #fff,inset 0 -1px rgba(83,145,181,.15),0 7px 18px rgba(72,132,171,.16);
    -webkit-backdrop-filter:blur(18px) saturate(190%);backdrop-filter:blur(18px) saturate(190%);
  }
  .orion-topbar .history-toggle,.orion-topbar .top-button,.orion-topbar .new-chat-button{
    border:1px solid rgba(255,255,255,.90);
    background:linear-gradient(145deg,rgba(255,255,255,.82),rgba(205,231,247,.46));
    color:#24516e;
    box-shadow:inset 0 1px rgba(255,255,255,.98),inset 0 -1px rgba(104,158,190,.12),0 6px 16px rgba(69,126,162,.12);
    -webkit-backdrop-filter:blur(22px) saturate(185%);backdrop-filter:blur(22px) saturate(185%);
    transition:transform .22s ease,background .22s ease;
  }
  .orion-topbar .history-toggle:active,.orion-topbar .top-button:active,.orion-topbar .new-chat-button:active{transform:scale(.96)}

  /* Hero: luminous light-and-shadow glass pane, like the supplied OriginOS 7 reference. */
  .orion-reference-hero{
    position:relative;overflow:hidden;
    border:1px solid rgba(255,255,255,.88);
    background:
      radial-gradient(ellipse at 86% 22%,rgba(255,255,255,.90),transparent 36%),
      linear-gradient(118deg,rgba(255,255,255,.76),rgba(199,231,249,.56) 48%,rgba(239,247,250,.72));
    box-shadow:inset 0 1.5px 1px rgba(255,255,255,.98),inset 0 -1px rgba(100,160,194,.13),0 16px 34px rgba(73,127,161,.14);
    -webkit-backdrop-filter:blur(24px) saturate(165%);backdrop-filter:blur(24px) saturate(165%);
  }
  .orion-reference-hero::after{
    content:"";position:absolute;inset:0;pointer-events:none;border-radius:inherit;
    background:linear-gradient(118deg,rgba(255,255,255,.48),transparent 32%,transparent 68%,rgba(255,255,255,.30));
  }
  .orion-reference-copy .orion-hero-eyebrow{color:#337c9c;text-shadow:none}
  .orion-reference-copy h1,.orion-reference-copy h1 span{color:#163e5d;text-shadow:0 1px 0 rgba(255,255,255,.85)}
  .orion-reference-copy .orion-hero-subtitle{color:#285979}
  .orion-reference-copy .orion-hero-description{color:#4d7188}
  .orion-reference-robot{filter:drop-shadow(0 8px 14px rgba(66,130,169,.20))}
  .dashboard-section-heading h2{color:#193f5b}
  .dashboard-section-heading .section-kicker{color:#4387a2;text-shadow:none}

  /* Feature cards: pearlescent glass, clear dark ink, no neon outlines. */
  .home-dashboard .feature-tile{
    border:1px solid rgba(255,255,255,.88);
    background:linear-gradient(145deg,rgba(255,255,255,.80),rgba(221,240,250,.54) 58%,rgba(255,255,255,.66));
    box-shadow:inset 0 1px rgba(255,255,255,.98),inset 0 -1px rgba(113,166,194,.10),0 9px 22px rgba(69,123,154,.12);
    -webkit-backdrop-filter:blur(20px) saturate(170%);backdrop-filter:blur(20px) saturate(170%);
    transition:transform .24s ease,box-shadow .24s ease,background .24s ease;
  }
  .home-dashboard .feature-tile strong{color:#1c4662}
  .home-dashboard .feature-tile small{color:#5c7b90}
  .home-dashboard .feature-tile:active{transform:scale(.975)}
  .home-dashboard .feature-tile:hover{
    background:linear-gradient(145deg,rgba(255,255,255,.94),rgba(214,238,250,.70));
    box-shadow:inset 0 1px #fff,0 13px 25px rgba(69,123,154,.16);
  }
  .home-dashboard .tile-icon{
    border:1px solid rgba(255,255,255,.94);
    background:linear-gradient(145deg,#fff,#e0f1fa);
    color:#397da3;box-shadow:inset 0 1px #fff,0 4px 10px rgba(75,133,166,.13);filter:none;text-shadow:none;
  }
  .home-dashboard .tile-agent .tile-icon{background:linear-gradient(145deg,#fff,#e5e9fa);color:#7777ad}
  .home-dashboard .tile-memory .tile-icon{background:linear-gradient(145deg,#fff,#dff5f0);color:#448f88}
  .home-dashboard .tile-study .tile-icon{background:linear-gradient(145deg,#fff,#f8eedc);color:#a18049}
  .home-dashboard .tile-create .tile-icon{background:linear-gradient(145deg,#fff,#f7e6ef);color:#ae7393}

  /* Input: glass capsule with soft specular reflection and readable placeholder. */
  .home-dashboard .dashboard-composer,.chat-composer{
    position:relative;overflow:hidden;
    border:1px solid rgba(255,255,255,.96);
    background:linear-gradient(120deg,rgba(255,255,255,.88),rgba(210,235,248,.58) 52%,rgba(255,255,255,.78));
    box-shadow:inset 0 1.5px 1px #fff,inset 0 -1px rgba(92,153,188,.12),0 11px 26px rgba(66,122,157,.15);
    -webkit-backdrop-filter:blur(28px) saturate(185%);backdrop-filter:blur(28px) saturate(185%);
  }
  .home-dashboard .dashboard-composer::before,.chat-composer::before{
    content:"";position:absolute;inset:1px 1px auto;height:42%;border-radius:inherit;pointer-events:none;
    background:linear-gradient(180deg,rgba(255,255,255,.56),transparent);
  }
  .home-dashboard .dashboard-composer textarea,.chat-composer textarea{color:#214a65}
  .home-dashboard .dashboard-composer textarea::placeholder,.chat-composer textarea::placeholder{color:#7895a8}
  .home-dashboard .composer-spark{color:#4c91b4;text-shadow:none}
  .home-dashboard .dashboard-composer .send-button,.chat-composer .send-button{
    border:1px solid rgba(255,255,255,.96);
    background:linear-gradient(145deg,#fff,#d6edf9);color:#397ca2;
    box-shadow:inset 0 1px #fff,0 5px 12px rgba(67,126,164,.15);
  }
  .home-dashboard .dashboard-footer{color:#63839a}
  .home-dashboard .dashboard-footer strong{color:#2e7196;text-shadow:none}

  /* Floating bottom glass dock with soft optical rim and lifted active tab. */
  .home-dashboard .bottom-navigation{
    left:10px;right:10px;bottom:calc(7px + env(safe-area-inset-bottom));
    padding:7px 8px;border:1px solid rgba(255,255,255,.96);border-radius:26px;
    background:linear-gradient(125deg,rgba(255,255,255,.84),rgba(213,237,249,.56) 52%,rgba(255,255,255,.78));
    box-shadow:inset 0 1.5px 1px #fff,inset 0 -1px rgba(92,153,188,.12),0 12px 28px rgba(66,122,157,.20);
    -webkit-backdrop-filter:blur(34px) saturate(190%);backdrop-filter:blur(34px) saturate(190%);
  }
  .home-dashboard .bottom-navigation button{
    border:1px solid transparent;border-radius:19px;color:#68869a;
    transition:transform .24s ease,background .24s ease,color .24s ease,box-shadow .24s ease;
  }
  .home-dashboard .bottom-navigation button[aria-current="page"],.home-dashboard .bottom-navigation button.active{
    color:#176b9b;border-color:rgba(255,255,255,.94);
    background:linear-gradient(145deg,rgba(255,255,255,.96),rgba(203,232,248,.78));
    box-shadow:inset 0 1px #fff,0 5px 14px rgba(67,126,164,.16);
  }
  .home-dashboard .bottom-navigation button:active{transform:scale(.94)}

  /* Sidebar: floating pane with real translucency, refraction highlights and spring entrance. */
  .history-drawer-backdrop{
    background:rgba(65,104,131,.16);
    -webkit-backdrop-filter:blur(16px) saturate(135%);backdrop-filter:blur(16px) saturate(135%);
    animation:orionBackdropIn .28s ease-out both;
  }
  .history-drawer{
    position:relative;width:min(370px,88vw);height:calc(100% - 14px);margin:7px 0 7px 7px;
    padding:20px 14px calc(20px + env(safe-area-inset-bottom));overflow:hidden;
    border:1px solid rgba(255,255,255,.94);border-radius:28px;
    background:
      radial-gradient(ellipse at 8% 0%,rgba(255,255,255,.92),transparent 42%),
      linear-gradient(145deg,rgba(244,251,255,.86),rgba(203,230,246,.70) 48%,rgba(235,247,251,.82)),
      rgba(229,244,252,.74);
    box-shadow:inset 0 1.5px 1px #fff,inset 0 -1px rgba(79,145,181,.13),12px 16px 42px rgba(48,101,137,.22);
    -webkit-backdrop-filter:blur(42px) saturate(195%);backdrop-filter:blur(42px) saturate(195%);
    color:#214963;animation:orionDrawerSpring .52s cubic-bezier(.16,1,.3,1) both;
  }
  .history-drawer::before{
    content:"";position:absolute;inset:0 0 auto;height:36%;pointer-events:none;
    background:linear-gradient(165deg,rgba(255,255,255,.62),rgba(255,255,255,.08) 55%,transparent);
  }
  .history-drawer>*{position:relative;z-index:1}
  .history-drawer-head{color:#1d4967;border-bottom:1px solid rgba(93,146,176,.20)}
  .history-drawer-head button,.drawer-brand-mark{
    border:1px solid rgba(255,255,255,.94);
    background:linear-gradient(145deg,rgba(255,255,255,.96),rgba(207,232,246,.72));
    color:#397da3;box-shadow:inset 0 1px #fff,0 5px 13px rgba(70,130,165,.13);
  }
  .history-new-chat{
    border:1px solid rgba(255,255,255,.96);
    background:linear-gradient(135deg,rgba(255,255,255,.90),rgba(202,231,247,.72));
    color:#245a7a;box-shadow:inset 0 1px #fff,0 6px 15px rgba(69,126,160,.12);
  }
  .drawer-navigation{border-bottom-color:rgba(93,146,176,.22)}
  .drawer-navigation button{border:1px solid transparent;border-radius:16px;color:#3e6882;transition:background .22s ease,transform .22s ease}
  .drawer-navigation button.active,.drawer-navigation button:focus-visible{
    border-color:rgba(255,255,255,.96);
    background:linear-gradient(120deg,rgba(255,255,255,.94),rgba(199,228,245,.74));
    box-shadow:inset 0 1px #fff,0 5px 13px rgba(68,126,160,.12);color:#176d9d;
  }
  .drawer-navigation button:active{transform:scale(.975)}
  .drawer-history-title{color:#214b67}
  .drawer-history-title span{color:#54809b}
  .history-search{
    border:1px solid rgba(255,255,255,.96);
    background:linear-gradient(145deg,rgba(255,255,255,.86),rgba(207,232,246,.66));
    color:#49738c;box-shadow:inset 0 1px #fff;
    -webkit-backdrop-filter:blur(18px);backdrop-filter:blur(18px);
  }
  .history-search input{color:#234e69}
  .history-search input::placeholder{color:#829daf}
  .history-session{border-color:transparent}
  .history-session.active,.history-session:active{border-color:rgba(255,255,255,.92);background:rgba(255,255,255,.56);box-shadow:inset 0 1px #fff}
  .history-session-icon{background:rgba(255,255,255,.70);color:#397da3}
  .history-session strong{color:#244e68}
  .history-session small,.history-empty{color:#69889d}
  .history-pin{color:#4e86a5}
  .history-pin.pinned{background:rgba(255,255,255,.7);color:#286d95}
  .history-delete{border:1px solid rgba(229,142,157,.48);background:rgba(255,228,233,.76);color:#a74e62}
  .history-delete-all{border:1px solid rgba(226,144,160,.58);background:linear-gradient(135deg,rgba(255,232,237,.92),rgba(247,205,215,.72));color:#9b4058;box-shadow:inset 0 1px #fff}
  .history-drawer-bottom{border-color:rgba(93,146,176,.22);color:#64849a}
  .history-drawer-bottom strong{color:#2d7297;text-shadow:none}

  /* Incoming and outgoing messages: animated liquid-glass arrival, sheen sweep and gentle depth. */
  .assistant-message,.user-message{animation:orionMessageArrive .48s cubic-bezier(.18,.86,.32,1) both}
  .assistant-message .message-content,.assistant-card{
    position:relative;overflow:hidden;
    border:1px solid rgba(255,255,255,.92);
    background:linear-gradient(145deg,rgba(255,255,255,.88),rgba(218,239,250,.72) 55%,rgba(255,255,255,.82));
    color:#244b65;
    box-shadow:inset 0 1px rgba(255,255,255,.98),inset 0 -1px rgba(91,151,183,.10),0 9px 22px rgba(65,121,155,.13);
    -webkit-backdrop-filter:blur(24px) saturate(180%);backdrop-filter:blur(24px) saturate(180%);
  }
  .assistant-message .message-content::after,.user-message .message-content::after{
    content:"";position:absolute;inset:-20% auto -20% -65%;width:42%;pointer-events:none;
    background:linear-gradient(105deg,transparent,rgba(255,255,255,.58),transparent);
    transform:skewX(-18deg);animation:orionMessageSheen 1.05s ease-out .12s both;
  }
  .assistant-message-heading{color:#36799d}
  .assistant-message .message-content p,.assistant-message .message-content li{color:#294f68}
  .user-message .message-content{
    position:relative;overflow:hidden;
    border:1px solid rgba(255,255,255,.94);
    background:linear-gradient(135deg,rgba(191,228,249,.92),rgba(226,243,252,.86));
    color:#214d6b;
    box-shadow:inset 0 1px #fff,0 7px 18px rgba(64,125,161,.14);
    -webkit-backdrop-filter:blur(20px) saturate(180%);backdrop-filter:blur(20px) saturate(180%);
  }
  .assistant-avatar{background:linear-gradient(145deg,#fff,#dceefa);color:#3983a9;border:1px solid rgba(255,255,255,.96);box-shadow:0 4px 12px rgba(68,128,163,.14)}
  .chat-screen{color:#234a65}
  .message-rendered-content{position:relative;z-index:1}
  .thinking{
    display:inline-flex;align-items:center;gap:7px;padding:11px 15px;border-radius:18px;
    border:1px solid rgba(255,255,255,.94);
    background:linear-gradient(145deg,rgba(255,255,255,.90),rgba(209,234,247,.72));
    box-shadow:inset 0 1px #fff,0 6px 16px rgba(65,124,158,.12);
    -webkit-backdrop-filter:blur(22px) saturate(180%);backdrop-filter:blur(22px) saturate(180%);
  }
  .thinking span{background:#69a9cc;box-shadow:0 0 0 3px rgba(105,169,204,.12);animation:orionGlassDot 1.15s ease-in-out infinite}
  .thinking span:nth-child(2){animation-delay:.14s}.thinking span:nth-child(3){animation-delay:.28s}
  .thinking-pill,.agent-live-pill{
    border:1px solid rgba(255,255,255,.9);
    background:linear-gradient(145deg,rgba(255,255,255,.9),rgba(210,235,248,.7));
    color:#397da2;box-shadow:inset 0 1px #fff,0 3px 9px rgba(65,124,158,.10);
  }
  .streaming-cursor{width:7px;height:7px;border-radius:50%;background:#55a8d2;box-shadow:0 0 0 4px rgba(85,168,210,.15);animation:orionCursorPulse 1.1s ease-in-out infinite}
  .source-results,.source-result-card,.activity-feed,.composer-tools-panel,.orion-modal{
    border:1px solid rgba(255,255,255,.88);
    background:linear-gradient(145deg,rgba(255,255,255,.86),rgba(213,237,248,.72));
    color:#244e68;box-shadow:inset 0 1px #fff,0 7px 18px rgba(65,121,155,.11);
    -webkit-backdrop-filter:blur(22px) saturate(175%);backdrop-filter:blur(22px) saturate(175%);
  }
  .source-results-heading,.source-result-card strong,.orion-modal-head h2,.orion-setting-row strong,.orion-help-item strong{color:#214d69}
  .source-results small,.source-result-card span,.orion-setting-row p,.orion-help-item p,.orion-modal-note{color:#66869b}
  .source-result-card{background:rgba(255,255,255,.54)}
  .orion-setting-row,.orion-help-item{border-color:rgba(92,149,181,.18)}
  .orion-modal-head>button{background:rgba(255,255,255,.78);color:#367da4}
  .orion-switch.active{background:#69a9a5}
  .orion-feedback-link{background:linear-gradient(135deg,#d8effa,#fff);border:1px solid #fff;color:#28688e}
  .message-content a{color:#1477aa}
  .activity-feed{border-color:rgba(255,255,255,.9);color:#426d85}
  .composer-tools-panel button{border-color:rgba(255,255,255,.92);background:rgba(255,255,255,.65);color:#315f7b}
  .composer-tools-panel button.active{border-color:#fff;background:rgba(187,225,245,.8);color:#176d9b}
  .chat-search-button,.history-toggle{color:#397da2}
  .online-pill{border-color:rgba(91,171,143,.32);background:rgba(211,244,228,.76);color:#357d66;box-shadow:none}
  .public-progress-track{background:rgba(76,139,174,.14)}
  .public-progress-track span{background:linear-gradient(90deg,#8bc7e6,#fff,#a8d8df);background-size:200% 100%}
  .response-heading-main,.response-heading-blue,.response-heading-violet{color:#244f6b;background:rgba(255,255,255,.58);border-left-color:#80bad8}
  .response-callout{border-left-color:#76b8c8;background:rgba(202,237,235,.60);color:#315f6b}
  .response-table-wrap{border-color:rgba(255,255,255,.88)}
  .response-table th{color:#244f6b;background:rgba(255,255,255,.72)}
  .response-table td{border-color:rgba(98,153,181,.16);color:#315b73}
  .response-table tr:nth-child(even) td{background:rgba(255,255,255,.35)}
  .response-code-card{border-color:rgba(255,255,255,.88);background:rgba(235,246,252,.92)}
  .response-code-label{background:rgba(255,255,255,.76);color:#39799a}
  .message-content .response-code-card pre{background:rgba(235,246,252,.92);color:#254e68}
  .message-content code{color:#226b91;background:rgba(191,228,246,.45)}
  .response-divider{background:linear-gradient(90deg,transparent,rgba(100,163,194,.34),transparent)}

  @keyframes orionLightRefraction{0%{transform:translate3d(-1.5%,0,0) scale(1)}100%{transform:translate3d(1.5%,-1%,0) scale(1.06)}}
  @keyframes orionBackdropIn{from{opacity:0}to{opacity:1}}
  @keyframes orionDrawerSpring{0%{opacity:0;transform:translate3d(-28px,0,0) scale(.97)}72%{opacity:1;transform:translate3d(3px,0,0) scale(1.006)}100%{opacity:1;transform:translate3d(0,0,0) scale(1)}}
  @keyframes orionMessageArrive{0%{opacity:0;transform:translate3d(0,13px,0) scale(.985);filter:blur(5px)}70%{opacity:1;filter:blur(0);transform:translate3d(0,-1px,0) scale(1.002)}100%{opacity:1;transform:translate3d(0,0,0) scale(1);filter:blur(0)}}
  @keyframes orionMessageSheen{0%{left:-65%;opacity:0}18%{opacity:.9}100%{left:135%;opacity:0}}
  @keyframes orionGlassDot{0%,80%,100%{transform:translateY(0);opacity:.5}40%{transform:translateY(-4px);opacity:1}}
  @keyframes orionCursorPulse{0%,100%{transform:scale(.86);opacity:.72}50%{transform:scale(1.12);opacity:1}}
  @media(max-width:700px){
    .orion-reference-hero{background-position:center}
    .home-dashboard .feature-tile{min-height:84px}
    .home-dashboard .bottom-navigation{left:8px;right:8px;bottom:calc(6px + env(safe-area-inset-bottom));border-radius:24px}
    .history-drawer{width:min(370px,90vw);height:calc(100% - 12px);margin:6px 0 6px 6px;border-radius:26px}
  }
  @media(prefers-reduced-motion:reduce){
    .orion-app::before,.history-drawer-backdrop,.history-drawer,.assistant-message,.user-message,
    .assistant-message .message-content::after,.user-message .message-content::after,.thinking span,.streaming-cursor{animation:none!important}
    .home-dashboard .feature-tile,.home-dashboard .bottom-navigation button,.drawer-navigation button{transition:none!important}
  }

  /* ORION Premium Liquid Glass v3 — balanced light/shadow, optical depth and calm motion. */
  :root{
    color-scheme:light;
    --orion-ink:#173d59;
    --orion-muted:#587b92;
    --orion-glass-white:rgba(255,255,255,.58);
    --orion-glass-edge:rgba(255,255,255,.88);
    --orion-glass-shadow:rgba(52,112,151,.16);
  }
  html,body{
    background:#dceef8;
    color:var(--orion-ink);
  }
  body{
    background:
      radial-gradient(ellipse at 10% 8%,rgba(255,255,255,.92),transparent 34%),
      radial-gradient(ellipse at 88% 14%,rgba(155,218,245,.62),transparent 38%),
      linear-gradient(145deg,#e9f5fb 0%,#d9edf8 48%,#eaf4f8 100%);
  }
  .orion-app{
    isolation:isolate;
    min-height:100dvh;
    overflow-x:clip;
    color:var(--orion-ink);
    background:
      radial-gradient(ellipse at 12% 10%,rgba(255,255,255,.96),transparent 31%),
      radial-gradient(ellipse at 90% 18%,rgba(144,211,241,.62),transparent 37%),
      radial-gradient(ellipse at 78% 78%,rgba(171,224,232,.48),transparent 35%),
      radial-gradient(ellipse at 22% 88%,rgba(255,255,255,.58),transparent 32%),
      linear-gradient(145deg,#eaf5fb 0%,#d9edf8 42%,#e7f2f7 72%,#d6eaf4 100%);
  }
  .orion-app::before{
    content:"";
    position:fixed;
    z-index:-1;
    inset:-24%;
    pointer-events:none;
    background:
      radial-gradient(ellipse at 24% 28%,rgba(255,255,255,.76),transparent 26%),
      radial-gradient(ellipse at 76% 38%,rgba(111,193,229,.30),transparent 31%),
      radial-gradient(ellipse at 58% 82%,rgba(255,255,255,.48),transparent 30%);
    filter:blur(42px);
    transform:translate3d(-1%,0,0);
    animation:orionAmbientLight 30s ease-in-out infinite alternate;
  }
  .orion-glow{opacity:0!important;filter:none!important}

  /* Glass is a material layer: transparent, edge-lit and softly shadowed. */
  .orion-topbar{
    background:rgba(239,248,253,.56)!important;
    border-bottom:1px solid rgba(255,255,255,.78)!important;
    box-shadow:0 8px 26px rgba(50,105,140,.09),inset 0 1px rgba(255,255,255,.88)!important;
    -webkit-backdrop-filter:blur(34px) saturate(190%);
    backdrop-filter:blur(34px) saturate(190%);
  }
  .orion-topbar .brand-text,.orion-topbar .brand-copy{color:#1b4664}
  .orion-topbar .brand-copy small{color:#66869a}
  .orion-topbar .brand-orbit{
    color:#347fa7;
    border:1px solid rgba(255,255,255,.96);
    background:radial-gradient(circle at 28% 18%,#fff 0%,rgba(235,248,255,.86) 38%,rgba(153,211,239,.54) 100%);
    box-shadow:inset 0 1.5px 1px #fff,inset 0 -1px rgba(63,132,172,.16),0 8px 18px rgba(63,128,164,.15);
    -webkit-backdrop-filter:blur(20px) saturate(190%);backdrop-filter:blur(20px) saturate(190%);
  }
  .orion-topbar .history-toggle,.orion-topbar .top-button,.orion-topbar .new-chat-button,.orion-topbar .back-home-button{
    color:#285773;
    border:1px solid rgba(255,255,255,.94);
    background:linear-gradient(145deg,rgba(255,255,255,.76),rgba(199,229,246,.42));
    box-shadow:inset 0 1px rgba(255,255,255,.96),inset 0 -1px rgba(86,150,186,.10),0 6px 16px rgba(58,116,151,.11);
    -webkit-backdrop-filter:blur(25px) saturate(185%);backdrop-filter:blur(25px) saturate(185%);
    transition:transform .22s ease,background .22s ease,box-shadow .22s ease;
  }
  .orion-topbar button:active{transform:scale(.96)}

  /* Origin-style luminous hero with layered light, soft shadow and subtle refraction. */
  .orion-reference-hero{
    position:relative;
    isolation:isolate;
    overflow:hidden;
    border:1px solid rgba(255,255,255,.94)!important;
    background:
      radial-gradient(ellipse at 82% 22%,rgba(255,255,255,.96),transparent 34%),
      radial-gradient(ellipse at 92% 82%,rgba(118,203,235,.34),transparent 36%),
      linear-gradient(118deg,rgba(255,255,255,.76),rgba(204,234,249,.52) 48%,rgba(235,248,252,.68))!important;
    box-shadow:inset 0 1.5px 1px rgba(255,255,255,.98),inset 0 -1px rgba(75,145,184,.12),0 18px 38px rgba(57,119,155,.14)!important;
    -webkit-backdrop-filter:blur(28px) saturate(175%);backdrop-filter:blur(28px) saturate(175%);
  }
  .orion-reference-hero::before{
    content:"";position:absolute;z-index:-1;inset:-30% auto -30% -45%;width:70%;
    background:linear-gradient(105deg,transparent 18%,rgba(255,255,255,.52) 48%,transparent 78%);
    transform:skewX(-18deg);animation:orionHeroReflection 12s ease-in-out infinite;
    pointer-events:none;
  }
  .orion-reference-hero::after{
    content:"";position:absolute;inset:0;z-index:-1;pointer-events:none;border-radius:inherit;
    background:linear-gradient(145deg,rgba(255,255,255,.26),transparent 35%,transparent 72%,rgba(255,255,255,.18));
  }
  .orion-reference-copy .orion-hero-eyebrow{color:#3b829e;text-shadow:none}
  .orion-reference-copy h1,.orion-reference-copy h1 span{color:#173f5c;text-shadow:0 1px rgba(255,255,255,.8)}
  .orion-reference-copy .orion-hero-subtitle{color:#2b5c78}
  .orion-reference-copy .orion-hero-description{color:#5b7e93}
  .orion-reference-robot{filter:drop-shadow(0 10px 16px rgba(54,119,158,.20))}
  .dashboard-section-heading h2{color:#1d4966}
  .dashboard-section-heading .section-kicker{color:#4386a1;text-shadow:none}

  /* Cards: translucent pearl glass with readable text, not opaque white blocks. */
  .home-dashboard .feature-tile{
    position:relative;
    overflow:hidden;
    border:1px solid rgba(255,255,255,.92)!important;
    background:linear-gradient(145deg,rgba(255,255,255,.66),rgba(203,231,246,.38) 52%,rgba(255,255,255,.54))!important;
    box-shadow:inset 0 1.5px 1px rgba(255,255,255,.96),inset 0 -1px rgba(84,148,181,.10),0 9px 24px rgba(54,115,151,.11)!important;
    -webkit-backdrop-filter:blur(24px) saturate(180%);backdrop-filter:blur(24px) saturate(180%);
    transition:transform .24s ease,box-shadow .24s ease,background .24s ease;
  }
  .home-dashboard .feature-tile::before{
    content:"";position:absolute;inset:0 0 auto;height:42%;pointer-events:none;
    background:linear-gradient(180deg,rgba(255,255,255,.40),transparent);
  }
  .home-dashboard .feature-tile strong{color:#1e4b68}
  .home-dashboard .feature-tile small{color:#5c7c91}
  .home-dashboard .feature-tile:active{transform:scale(.975)}
  .home-dashboard .feature-tile:hover{box-shadow:inset 0 1.5px #fff,0 13px 28px rgba(54,115,151,.16)!important}
  .home-dashboard .tile-icon{
    border:1px solid rgba(255,255,255,.98);
    background:linear-gradient(145deg,#fff,rgba(218,239,250,.88));
    color:#397da3;
    box-shadow:inset 0 1px #fff,0 5px 12px rgba(66,128,164,.13);
    filter:none;text-shadow:none;
  }

  /* Composer and input controls get a clearer optical rim and floating shadow. */
  .dashboard-composer,.chat-screen .composer,.home-dashboard .dashboard-composer{
    position:relative;
    overflow:hidden;
    border:1px solid rgba(255,255,255,.98)!important;
    background:linear-gradient(120deg,rgba(255,255,255,.72),rgba(196,228,245,.43) 50%,rgba(255,255,255,.64))!important;
    box-shadow:inset 0 1.5px 1px #fff,inset 0 -1px rgba(80,145,180,.12),0 13px 30px rgba(55,116,151,.16)!important;
    -webkit-backdrop-filter:blur(32px) saturate(190%);backdrop-filter:blur(32px) saturate(190%);
  }
  .dashboard-composer::before,.chat-screen .composer::before{
    content:"";position:absolute;inset:1px 1px auto;height:44%;border-radius:inherit;pointer-events:none;
    background:linear-gradient(180deg,rgba(255,255,255,.48),transparent);
  }
  .dashboard-composer textarea,.chat-screen .composer textarea{color:#214d69}
  .dashboard-composer textarea::placeholder,.chat-screen .composer textarea::placeholder{color:#7896a9}
  .composer-spark{color:#4689ac;text-shadow:none}
  .dashboard-composer .icon-button,.chat-screen .composer .icon-button{
    border:1px solid rgba(255,255,255,.94);
    background:linear-gradient(145deg,rgba(255,255,255,.94),rgba(204,232,247,.72));
    color:#287ca7;box-shadow:inset 0 1px #fff,0 5px 13px rgba(59,121,157,.13);
  }
  .dashboard-composer .send-button,.chat-screen .composer .send-button{
    border:1px solid rgba(255,255,255,.96);
    background:linear-gradient(145deg,#fff,rgba(199,230,247,.88));
    color:#397ca2;box-shadow:inset 0 1px #fff,0 5px 13px rgba(59,121,157,.13);
  }
  .online-pill{border:1px solid rgba(255,255,255,.88);background:rgba(222,247,235,.72);color:#357b66;box-shadow:0 4px 12px rgba(63,148,118,.08)}
  .dashboard-footer{color:#67869a}
  .dashboard-footer strong{color:#2e7599;text-shadow:none}

  /* Floating glass dock: separated from the page, never a solid footer strip. */
  .home-dashboard .bottom-navigation{
    left:12px;right:12px;bottom:calc(8px + env(safe-area-inset-bottom));
    padding:7px 8px;
    border:1px solid rgba(255,255,255,.96)!important;
    border-radius:27px!important;
    background:linear-gradient(125deg,rgba(255,255,255,.76),rgba(202,230,246,.46) 52%,rgba(255,255,255,.70))!important;
    box-shadow:inset 0 1.5px 1px #fff,inset 0 -1px rgba(81,146,181,.12),0 13px 32px rgba(49,108,145,.20)!important;
    -webkit-backdrop-filter:blur(38px) saturate(205%);backdrop-filter:blur(38px) saturate(205%);
  }
  .home-dashboard .bottom-navigation button{
    border:1px solid transparent;border-radius:21px;color:#64849a;
    transition:transform .22s ease,background .22s ease,color .22s ease,box-shadow .22s ease;
  }
  .home-dashboard .bottom-navigation button.active,.home-dashboard .bottom-navigation button[aria-current="page"]{
    color:#176e9e;border-color:rgba(255,255,255,.96);
    background:linear-gradient(145deg,rgba(255,255,255,.96),rgba(190,226,246,.74));
    box-shadow:inset 0 1px #fff,0 5px 14px rgba(52,119,158,.15);
  }
  .home-dashboard .bottom-navigation button:active{transform:scale(.94)}

  /* Side menu is a floating translucent glass sheet with a real backdrop. */
  .history-drawer-backdrop{
    background:rgba(60,105,132,.17)!important;
    -webkit-backdrop-filter:blur(18px) saturate(145%)!important;
    backdrop-filter:blur(18px) saturate(145%)!important;
    animation:orionBackdropAppear .28s ease-out both;
  }
  .history-drawer{
    position:relative;
    width:min(380px,89vw);
    height:calc(100% - 14px);
    margin:7px 0 7px 7px;
    padding:20px 14px calc(20px + env(safe-area-inset-bottom));
    overflow:hidden;
    border:1px solid rgba(255,255,255,.96)!important;
    border-radius:30px!important;
    background:
      radial-gradient(ellipse at 0% 0%,rgba(255,255,255,.94),transparent 43%),
      linear-gradient(145deg,rgba(244,251,255,.82),rgba(185,222,242,.58) 48%,rgba(237,248,252,.78))!important;
    box-shadow:inset 0 1.5px 1px #fff,inset 0 -1px rgba(70,137,175,.13),14px 18px 46px rgba(46,102,139,.24)!important;
    -webkit-backdrop-filter:blur(46px) saturate(205%)!important;
    backdrop-filter:blur(46px) saturate(205%)!important;
    color:#204b67;
    animation:orionDrawerFloatIn .48s cubic-bezier(.16,1,.3,1) both;
  }
  .history-drawer::before{
    content:"";position:absolute;inset:0 0 auto;height:36%;pointer-events:none;
    background:linear-gradient(165deg,rgba(255,255,255,.66),rgba(255,255,255,.10) 54%,transparent);
  }
  .history-drawer>*{position:relative;z-index:1}
  .history-drawer-head{color:#1c4967;border-bottom:1px solid rgba(81,142,175,.20)}
  .history-drawer-head button,.drawer-brand-mark,.history-new-chat{
    border:1px solid rgba(255,255,255,.96);
    background:linear-gradient(145deg,rgba(255,255,255,.88),rgba(194,226,244,.66));
    color:#2b7198;
    box-shadow:inset 0 1px #fff,0 5px 14px rgba(61,122,158,.12);
  }
  .drawer-navigation{border-bottom-color:rgba(83,145,178,.20)}
  .drawer-navigation button{border:1px solid transparent;border-radius:17px;color:#416b83;transition:transform .22s ease,background .22s ease}
  .drawer-navigation button.active,.drawer-navigation button:focus-visible{
    border-color:rgba(255,255,255,.96);
    background:linear-gradient(120deg,rgba(255,255,255,.92),rgba(190,225,244,.72));
    color:#176d9d;box-shadow:inset 0 1px #fff,0 5px 14px rgba(57,119,155,.12);
  }
  .drawer-navigation button:active{transform:scale(.975)}
  .drawer-history-title{color:#214e6a}
  .drawer-history-title span{color:#5b8299}
  .history-search{
    border:1px solid rgba(255,255,255,.94);
    background:linear-gradient(145deg,rgba(255,255,255,.78),rgba(199,228,245,.56));
    color:#426e87;box-shadow:inset 0 1px #fff;
    -webkit-backdrop-filter:blur(20px);backdrop-filter:blur(20px);
  }
  .history-search input{color:#204d69}
  .history-search input::placeholder{color:#829eaf}
  .history-session.active,.history-session:active{
    border-color:rgba(255,255,255,.92);
    background:rgba(255,255,255,.48);
    box-shadow:inset 0 1px rgba(255,255,255,.88);
  }
  .history-session-icon{background:rgba(255,255,255,.70);color:#397da3}
  .history-session strong{color:#244e68}
  .history-session small,.history-empty{color:#6c8a9e}
  .history-pin{color:#4e86a5}
  .history-delete{border:1px solid rgba(224,142,158,.46);background:rgba(255,231,236,.72);color:#a54e62}
  .history-delete-all{border:1px solid rgba(226,144,160,.55);background:linear-gradient(135deg,rgba(255,236,240,.88),rgba(246,207,216,.66));color:#98465b}
  .history-drawer-bottom{border-color:rgba(83,145,178,.20);color:#68879b}
  .history-drawer-bottom strong{color:#2c7498;text-shadow:none}

  /* Chat surface and messages share the same material system. */
  .chat-screen{color:#234d68}
  .message{
    animation:orionMessageLift .42s cubic-bezier(.18,.82,.28,1) both;
  }
  .message-content{
    position:relative;
    isolation:isolate;
    overflow:hidden;
    border:1px solid rgba(255,255,255,.94);
    color:#254f69;
    background:linear-gradient(145deg,rgba(255,255,255,.72),rgba(204,231,246,.50) 55%,rgba(255,255,255,.64));
    box-shadow:inset 0 1px rgba(255,255,255,.96),inset 0 -1px rgba(77,142,178,.10),0 9px 23px rgba(51,111,148,.13);
    -webkit-backdrop-filter:blur(28px) saturate(185%);
    backdrop-filter:blur(28px) saturate(185%);
  }
  .message-content::before{
    content:"";position:absolute;z-index:-1;inset:0 0 auto;height:40%;pointer-events:none;
    background:linear-gradient(180deg,rgba(255,255,255,.44),transparent);
  }
  .message-content::after{
    content:"";position:absolute;z-index:2;inset:-20% auto -20% -75%;width:42%;
    pointer-events:none;
    background:linear-gradient(105deg,transparent,rgba(255,255,255,.62),transparent);
    transform:skewX(-18deg);
    animation:orionBubbleReflection 1.15s ease-out .08s both;
  }
  .assistant-card{
    background:linear-gradient(145deg,rgba(255,255,255,.78),rgba(199,229,245,.56) 54%,rgba(255,255,255,.70));
  }
  .user-message .message-content{
    color:#1e4c69;
    background:linear-gradient(135deg,rgba(179,222,246,.82),rgba(232,246,253,.76));
    border-radius:20px 20px 6px 20px;
  }
  .assistant-avatar{
    color:#347da4;
    border:1px solid rgba(255,255,255,.96);
    background:linear-gradient(145deg,#fff,rgba(205,232,247,.82));
    box-shadow:inset 0 1px #fff,0 5px 13px rgba(61,122,158,.13);
  }
  .assistant-message-heading{color:#397c9d}
  .assistant-message-heading strong{color:#245b79}
  .message-rendered-content{position:relative;z-index:1}
  .message-content p,.message-content li{color:inherit}
  .message-timestamp{color:#6b8b9f}
  .thinking{
    display:inline-flex;align-items:center;gap:7px;
    padding:11px 15px;border:1px solid rgba(255,255,255,.94);border-radius:18px;
    background:linear-gradient(145deg,rgba(255,255,255,.78),rgba(197,228,245,.58));
    box-shadow:inset 0 1px #fff,0 6px 16px rgba(55,117,154,.12);
    -webkit-backdrop-filter:blur(24px) saturate(185%);backdrop-filter:blur(24px) saturate(185%);
  }
  .thinking span{
    background:#68a9cd;
    box-shadow:0 0 0 3px rgba(104,169,205,.12);
    animation:orionLiquidDot 1.15s ease-in-out infinite;
  }
  .thinking span:nth-child(2){animation-delay:.14s}
  .thinking span:nth-child(3){animation-delay:.28s}
  .thinking-pill,.agent-live-pill{
    border:1px solid rgba(255,255,255,.92);
    background:linear-gradient(145deg,rgba(255,255,255,.86),rgba(197,228,245,.62));
    color:#397b9f;box-shadow:inset 0 1px #fff,0 3px 10px rgba(55,117,154,.10);
  }
  .streaming-cursor{
    display:inline-block;width:7px;height:7px;border-radius:50%;
    background:#55a8d2;box-shadow:0 0 0 4px rgba(85,168,210,.15);
    animation:orionLiquidCursor 1.1s ease-in-out infinite;
  }
  .activity-feed,.source-results,.source-result-card,.composer-tools-panel,.orion-modal{
    border:1px solid rgba(255,255,255,.92);
    background:linear-gradient(145deg,rgba(255,255,255,.80),rgba(201,229,245,.62));
    color:#244f69;
    box-shadow:inset 0 1px #fff,0 8px 20px rgba(53,113,149,.12);
    -webkit-backdrop-filter:blur(26px) saturate(180%);backdrop-filter:blur(26px) saturate(180%);
  }
  .source-results-heading,.source-result-card strong,.orion-modal-head h2,.orion-setting-row strong,.orion-help-item strong{color:#214d69}
  .source-results small,.source-result-card span,.orion-setting-row p,.orion-help-item p,.orion-modal-note{color:#66869b}
  .orion-setting-row,.orion-help-item{border-color:rgba(83,145,178,.18)}
  .orion-modal-head>button{background:rgba(255,255,255,.76);color:#367da4}
  .orion-feedback-link{background:linear-gradient(135deg,#d8effa,#fff);border:1px solid #fff;color:#28688e}
  .message-content a{color:#1477aa}
  .message-content code{color:#226b91;background:rgba(185,224,244,.42)}
  .response-callout{border-left-color:#72b5c7;background:rgba(198,236,234,.56);color:#315f6b}
  .response-divider{background:linear-gradient(90deg,transparent,rgba(92,155,187,.34),transparent)}
  .error-message{
    border:1px solid rgba(232,157,164,.66);
    background:rgba(255,239,241,.84);
    color:#994b57;
    box-shadow:0 6px 16px rgba(170,83,98,.08);
    -webkit-backdrop-filter:blur(20px);backdrop-filter:blur(20px);
  }

  @keyframes orionAmbientLight{0%{transform:translate3d(-1.5%,0,0) scale(1)}100%{transform:translate3d(1.5%,-1%,0) scale(1.055)}}
  @keyframes orionHeroReflection{0%,18%{transform:translateX(-12%) skewX(-18deg);opacity:0}42%{opacity:.9}72%,100%{transform:translateX(190%) skewX(-18deg);opacity:0}}
  @keyframes orionBackdropAppear{from{opacity:0}to{opacity:1}}
  @keyframes orionDrawerFloatIn{0%{opacity:0;transform:translate3d(-26px,0,0) scale(.975)}72%{opacity:1;transform:translate3d(3px,0,0) scale(1.004)}100%{opacity:1;transform:translate3d(0,0,0) scale(1)}}
  @keyframes orionMessageLift{0%{opacity:0;transform:translate3d(0,14px,0) scale(.985);filter:blur(4px)}68%{opacity:1;transform:translate3d(0,-1px,0) scale(1.002);filter:blur(0)}100%{opacity:1;transform:translate3d(0,0,0) scale(1);filter:blur(0)}}
  @keyframes orionBubbleReflection{0%{left:-75%;opacity:0}18%{opacity:.92}100%{left:140%;opacity:0}}
  @keyframes orionLiquidDot{0%,80%,100%{transform:translateY(0);opacity:.46}40%{transform:translateY(-4px);opacity:1}}
  @keyframes orionLiquidCursor{0%,100%{transform:scale(.84);opacity:.68}50%{transform:scale(1.14);opacity:1}}
  @media(max-width:700px){
    .home-dashboard .bottom-navigation{left:9px;right:9px;bottom:calc(7px + env(safe-area-inset-bottom));border-radius:25px}
    .history-drawer{width:min(380px,91vw);height:calc(100% - 12px);margin:6px 0 6px 6px;border-radius:27px!important}
    .message-content{max-width:min(720px,90%)}
  }
  @media(prefers-reduced-motion:reduce){
    .orion-app::before,.orion-reference-hero::before,.history-drawer-backdrop,.history-drawer,
    .message,.message-content::after,.thinking span,.streaming-cursor{animation:none!important}
    .home-dashboard .feature-tile,.home-dashboard .bottom-navigation button,.drawer-navigation button{transition:none!important}
  }


  /* Voice language control: explicit locale avoids silent Hinglish transliteration guesses. */
  .voice-language-select{
    min-width:58px;max-width:76px;height:38px;padding:0 5px;
    border:1px solid rgba(255,255,255,.94);border-radius:13px;
    color:#286789;background:linear-gradient(145deg,rgba(255,255,255,.92),rgba(198,229,246,.68));
    box-shadow:inset 0 1px #fff,0 4px 12px rgba(58,120,156,.11);
    font:600 11px/1 inherit;outline:none;
    -webkit-backdrop-filter:blur(18px) saturate(180%);backdrop-filter:blur(18px) saturate(180%);
  }
  .voice-language-select:disabled{opacity:.58}
  .voice-language-select:focus-visible{outline:2px solid #55a8d2;outline-offset:2px}
  .messages-container{scroll-padding-bottom:18px}
  .assistant-message .assistant-card{box-sizing:border-box}
  .assistant-message .message-content{box-sizing:border-box}
  @media(max-width:700px){.voice-language-select{min-width:54px;width:58px;height:36px;font-size:10px;padding:0 3px}}

  /* Voice dictation + full-width reading layout refinement. */
  .icon-button.listening{
    position:relative;
    color:#fff!important;
    border-color:rgba(70,157,197,.88)!important;
    background:linear-gradient(145deg,#65b7d7,#3188b4)!important;
    box-shadow:0 0 0 5px rgba(74,166,204,.16),0 7px 18px rgba(44,122,161,.24),inset 0 1px rgba(255,255,255,.72)!important;
    animation:orionMicPulse 1.35s ease-in-out infinite;
  }
  .icon-button.listening::after{
    content:"";position:absolute;inset:-7px;border:1px solid rgba(66,157,198,.48);
    border-radius:inherit;animation:orionMicRipple 1.6s ease-out infinite;pointer-events:none;
  }
  .assistant-message{
    width:100%;
    max-width:100%;
    gap:0;
    margin-left:0;
    margin-right:0;
  }
  .assistant-message .assistant-avatar{display:none!important}
  .assistant-message .assistant-card{
    width:100%;
    max-width:100%!important;
    min-width:0;
    margin:0;
    padding:12px 14px;
  }
  .assistant-message .message-content{
    width:100%;
    max-width:100%!important;
    font-size:13.5px;
    line-height:1.58;
  }
  .assistant-message .message-rendered-content{
    width:100%;
    max-width:100%;
    overflow-wrap:anywhere;
    word-break:normal;
  }
  .assistant-message .message-content p{margin:0 0 8px;line-height:1.58}
  .assistant-message .message-content h1,
  .assistant-message .message-content h2,
  .assistant-message .message-content h3,
  .assistant-message .message-content h4{margin:10px 0 6px;line-height:1.35}
  .assistant-message .message-content ul,
  .assistant-message .message-content ol{padding-left:19px;margin:7px 0}
  .assistant-message .message-content pre{max-width:100%;white-space:pre;overflow-x:auto}
  .assistant-message .message-content .response-table-wrap{max-width:100%;overflow-x:auto}
  @keyframes orionMicPulse{0%,100%{transform:scale(1)}50%{transform:scale(1.055)}}
  @keyframes orionMicRipple{0%{transform:scale(.92);opacity:.7}100%{transform:scale(1.24);opacity:0}}
  @media(max-width:700px){
    .chat-screen{width:calc(100% - 10px);padding-left:0;padding-right:0}
    .messages-container{padding-left:3px;padding-right:3px}
    .assistant-message .assistant-card{padding:11px 12px}
    .assistant-message .message-content{font-size:13px;line-height:1.56}
    .assistant-message .message-content p{line-height:1.56}
  }
  @media(prefers-reduced-motion:reduce){
    .icon-button.listening,.icon-button.listening::after{animation:none!important}
  }

  /* Mobile chat polish: compact header, single-line composer and reclaimed reading space. */
  @media(max-width:700px){
    .orion-topbar{
      height:62px!important;
      min-height:62px;
      padding:0 8px!important;
      gap:6px!important;
      justify-content:flex-start;
      overflow:hidden;
    }
    .orion-topbar .history-toggle{
      width:34px;height:34px;flex:0 0 34px;
    }
    .orion-topbar .back-home-button{
      width:30px;height:34px;flex:0 0 30px;
    }
    .orion-topbar .brand-button{
      min-width:0;flex:0 1 auto;gap:5px;padding:3px;
    }
    .orion-topbar .brand-orbit{
      width:34px;height:34px;flex:0 0 34px;font-size:21px;
    }
    .orion-topbar .brand-copy{min-width:0}
    .orion-topbar .brand-text{
      font-size:12px;letter-spacing:.045em;white-space:nowrap;
    }
    .orion-topbar .top-actions{
      min-width:0;flex:1 1 auto;gap:5px;justify-content:flex-end;
    }
    .orion-topbar .mode-pill{display:none!important}
    .orion-topbar .top-actions>a.new-chat-button{display:none!important}
    .orion-topbar .top-actions>button.new-chat-button{
      width:34px;height:34px;min-width:34px;padding:0;
      display:grid;place-items:center;font-size:0;line-height:1;
    }
    .orion-topbar .top-actions>button.new-chat-button::before{
      content:"＋";font-size:21px;font-weight:500;
    }
    .orion-topbar .top-button{width:34px;height:34px;flex:0 0 34px}
    .chat-screen{
      width:calc(100% - 12px)!important;
      height:calc(100dvh - 62px)!important;
      min-height:0;padding:7px 0 8px!important;
    }
    .messages-container{
      min-height:0;padding:5px 3px 12px!important;
      scroll-padding-bottom:12px;
    }
    .chat-composer{
      display:flex;align-items:center!important;gap:6px;
      width:100%;min-width:0;min-height:58px!important;
      padding:6px!important;border-radius:21px;
      flex-wrap:nowrap;
    }
    .chat-composer .composer-plus-button{
      width:34px;height:34px;flex:0 0 34px;
      display:grid;place-items:center;font-size:21px;
    }
    .chat-composer textarea{
      flex:1 1 0!important;width:0;min-width:0;
      min-height:38px!important;height:38px;max-height:96px;
      padding:8px 2px!important;margin:0;
      font-size:13px!important;line-height:1.35;
      white-space:pre-wrap;overflow-wrap:anywhere;
    }
    .chat-composer .voice-language-select{
      width:48px;min-width:48px;max-width:48px;
      height:34px;flex:0 0 48px;padding:0 2px;
      border-radius:12px;font-size:10px;
    }
    .chat-composer .icon-button,.chat-composer .send-button{
      width:38px;height:38px;flex:0 0 38px;border-radius:13px;
    }
    .chat-composer .icon-button svg{width:18px;height:18px}
  }
  /* Final mobile viewport fix: keep the message scroller and composer in separate flex rows. */
  @media(max-width:700px){
    .orion-topbar,.topbar{
      border-bottom:0!important;
      box-shadow:none!important;
    }
    .chat-screen{
      display:flex!important;
      flex-direction:column!important;
      height:calc(100dvh - 62px)!important;
      min-height:0!important;
      padding:4px 0 max(4px, env(safe-area-inset-bottom))!important;
      box-sizing:border-box!important;
      overflow:hidden!important;
    }
    .messages-container{
      flex:1 1 0!important;
      min-height:0!important;
      max-height:none!important;
      overflow-y:auto!important;
      overscroll-behavior:contain;
      /* Reserve a real scroll tail so the final lines can clear the fixed-height composer
         on mobile browsers with dynamic address-bar and safe-area viewport changes. */
      padding:4px 3px calc(104px + env(safe-area-inset-bottom))!important;
      margin:0!important;
      border:0!important;
      scroll-padding-bottom:calc(104px + env(safe-area-inset-bottom));
    }
    .chat-composer{
      position:relative!important;
      flex:0 0 auto!important;
      width:100%!important;
      margin:4px 0 0!important;
      transform:none!important;
    }
    .composer-credit{
      flex:0 0 auto;
      margin:3px 0 0!important;
      padding:0 0 2px!important;
      line-height:1.2;
    }
  }
  /* Keep the composer directly beneath the message viewport; remove the spacer seam. */
  .chat-hint{display:none!important}
  @media(max-width:700px){
    .chat-composer{margin-top:8px!important}
    .messages-container{padding-bottom:4px!important;scroll-padding-bottom:8px}
    .composer-credit{margin:7px 0 0!important;padding-bottom:2px}
  }
  @media(max-width:380px){
    .orion-topbar{gap:4px!important;padding:0 6px!important}
    .orion-topbar .brand-text{font-size:11px}
    .orion-topbar .top-actions{gap:3px}
    .chat-composer{gap:4px;padding:5px!important}
    .chat-composer .composer-plus-button{width:31px;height:34px;flex-basis:31px}
    .chat-composer .voice-language-select{width:44px;min-width:44px;max-width:44px;flex-basis:44px}
    .chat-composer .icon-button,.chat-composer .send-button{width:35px;height:35px;flex-basis:35px}
  }


  /* ORION Instagram-style message flow: the translucent action dock floats above the live scroller. */
  .chat-composer-dock{
    display:flex;align-items:center;justify-content:space-between;gap:10px;
  }
  .voice-language-option{
    display:flex;align-items:center;justify-content:space-between;gap:12px;
    width:100%;padding:8px 10px;color:#315e79;font-size:12px;
  }
  .chat-input-line{
    display:block;flex:1 1 auto;width:100%;min-width:0;
    min-height:38px;max-height:112px;resize:none;overflow-y:auto;
    border:0!important;border-radius:0!important;outline:none!important;
    padding:8px 10px!important;margin:0!important;
    background:transparent!important;color:#173d59!important;
    box-shadow:none!important;font:inherit;
  }
  .chat-input-line::placeholder{color:#7895a9}
  @media(max-width:700px){
    .chat-screen{
      position:relative!important;display:block!important;
      height:calc(100dvh - 62px)!important;min-height:0!important;
      padding:0!important;overflow:hidden!important;
    }
    .messages-container{
      position:absolute!important;inset:0!important;
      width:100%;height:100%!important;min-height:0!important;
      overflow-y:auto!important;overflow-x:hidden!important;
      padding:8px 3px calc(112px + env(safe-area-inset-bottom))!important;
      margin:0!important;border:0!important;
      scroll-padding-top:12px;
      scroll-padding-bottom:calc(112px + env(safe-area-inset-bottom));
      overscroll-behavior-y:contain;-webkit-overflow-scrolling:touch;
      scrollbar-width:none;
    }
    .messages-container::-webkit-scrollbar{display:none}
    .chat-composer{
      position:absolute!important;z-index:8!important;
      left:12px!important;right:12px!important;
      bottom:calc(7px + env(safe-area-inset-bottom))!important;
      width:auto!important;max-width:none!important;
      display:block!important;margin:0!important;padding:0!important;
      border:0!important;border-radius:0!important;
      background:transparent!important;box-shadow:none!important;
      overflow:visible!important;
    }
    .chat-composer-dock{
      display:flex!important;flex-direction:row!important;
      align-items:center!important;justify-content:space-between!important;
      gap:8px!important;width:100%!important;min-height:68px!important;
      padding:7px 9px!important;
      border:1px solid rgba(255,255,255,.96)!important;border-radius:38px!important;
      background:linear-gradient(125deg,rgba(255,255,255,.76),rgba(198,229,247,.48) 52%,rgba(255,255,255,.72))!important;
      box-shadow:inset 0 1.5px 1px rgba(255,255,255,.98),inset 0 -1px rgba(86,151,188,.12),0 10px 28px rgba(54,118,157,.20)!important;
      -webkit-backdrop-filter:blur(30px) saturate(190%)!important;
      backdrop-filter:blur(30px) saturate(190%)!important;
      pointer-events:auto;
    }
    .chat-composer .composer-plus-button,
    .chat-composer .icon-button,
    .chat-composer .send-button{
      width:46px!important;height:46px!important;min-width:46px!important;
      flex:0 0 46px!important;border-radius:50%!important;
      display:grid!important;place-items:center!important;
      border:1px solid rgba(255,255,255,.98)!important;
      background:linear-gradient(145deg,rgba(255,255,255,.98),rgba(207,234,248,.78))!important;
      color:#174d78!important;
      box-shadow:inset 0 1px rgba(255,255,255,.98),0 5px 14px rgba(52,119,158,.14)!important;
    }
    .chat-composer .composer-plus-button{font-size:27px!important;font-weight:400}
    .chat-composer .chat-input-line{
      order:0!important;display:block!important;
      flex:1 1 auto!important;width:0!important;min-width:0!important;
      min-height:42px!important;height:42px!important;max-height:88px!important;
      padding:8px 4px!important;margin:0!important;
      border:0!important;border-radius:0!important;
      background:transparent!important;color:#153e5e!important;
      font-size:15px!important;line-height:1.4!important;
      box-shadow:none!important;resize:none!important;
      -webkit-backdrop-filter:none!important;backdrop-filter:none!important;
    }
    .chat-composer .chat-input-line::placeholder{color:rgba(54,96,124,.70)}
    .chat-composer .icon-button svg{width:22px;height:22px}
    .chat-composer .send-button{
      background:linear-gradient(145deg,#56c6f5,#188bd4)!important;
      color:#fff!important;font-size:25px!important;
      box-shadow:inset 0 1px rgba(255,255,255,.60),0 7px 17px rgba(26,139,211,.28)!important;
    }
    .composer-credit{display:none!important}
    .composer-tools-panel{
      position:absolute!important;z-index:10!important;
      left:14px!important;right:14px!important;
      bottom:calc(84px + env(safe-area-inset-bottom))!important;
      width:auto!important;max-width:none!important;
      border:1px solid rgba(255,255,255,.92)!important;border-radius:22px!important;
      background:linear-gradient(145deg,rgba(255,255,255,.90),rgba(201,230,247,.76))!important;
      box-shadow:inset 0 1px #fff,0 10px 26px rgba(52,115,154,.18)!important;
      -webkit-backdrop-filter:blur(28px) saturate(180%)!important;
      backdrop-filter:blur(28px) saturate(180%)!important;
    }
    .voice-language-option .voice-language-select{
      width:100px;min-width:100px;max-width:100px;height:36px;
      border:1px solid rgba(255,255,255,.96);border-radius:12px;
      background:rgba(255,255,255,.78);color:#285b7a;
    }
  }
  @media(max-width:380px){
    .chat-composer{left:8px!important;right:8px!important}
    .chat-composer-dock{min-height:60px;padding:6px 8px;gap:8px}
    .chat-composer .composer-plus-button,.chat-composer .icon-button,.chat-composer .send-button{
      width:44px!important;height:44px!important;min-width:44px!important;flex-basis:44px!important;
    }
  }


  /* Final polish: true capsule dock, no square pseudo-frame, with a visible scroll-through gap below. */
  @media(max-width:700px){
    .chat-screen .chat-composer,
    .chat-screen form.chat-composer{
      left:12px!important;right:12px!important;
      bottom:calc(34px + env(safe-area-inset-bottom))!important;
      border:0!important;border-radius:999px!important;
      outline:0!important;background:transparent!important;
      box-shadow:none!important;overflow:visible!important;
    }
    .chat-screen .chat-composer::before,
    .chat-screen .chat-composer::after{
      content:none!important;display:none!important;
      border:0!important;background:none!important;box-shadow:none!important;
    }
    .chat-screen .chat-composer-dock{
      width:100%!important;min-height:70px!important;
      border:1px solid rgba(255,255,255,.98)!important;
      border-radius:999px!important;
      background:linear-gradient(125deg,rgba(255,255,255,.62),rgba(190,225,246,.34) 52%,rgba(255,255,255,.56))!important;
      box-shadow:inset 0 1.5px 1px rgba(255,255,255,.98),inset 0 -1px rgba(86,151,188,.10),0 9px 24px rgba(54,118,157,.17)!important;
      -webkit-backdrop-filter:blur(25px) saturate(185%)!important;
      backdrop-filter:blur(25px) saturate(185%)!important;
      overflow:visible!important;
    }
    /* Reserve space for the floating composer so the final message can scroll fully
       above it instead of remaining hidden underneath the translucent input dock. */
    .chat-screen .messages-container{
      padding-bottom:calc(124px + env(safe-area-inset-bottom))!important;
      scroll-padding-bottom:calc(124px + env(safe-area-inset-bottom))!important;
    }
  }
  @media(max-width:380px){
    .chat-screen .chat-composer,
    .chat-screen form.chat-composer{
      left:9px!important;right:9px!important;
      bottom:calc(30px + env(safe-area-inset-bottom))!important;
    }
    .chat-screen .chat-composer-dock{min-height:64px!important}
  }


`;
export default Home; 
