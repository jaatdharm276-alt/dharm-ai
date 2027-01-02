const MAX_SPEECH_CHARS = 6000;

export function normalizeDharmSpeechText(value) {
  if (typeof value !== "string") return "";
  return value
    .replace(/```[\s\S]*?```/g, " code block omitted ")
    .replace(/https?:\/\/\S+/gi, " link ")
    .replace(/[*_`>#|~]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_SPEECH_CHARS);
}

export function createDharmVoiceOutputAdapter({
  environment = globalThis.window,
  onState = () => {},
  onError = () => {},
} = {}) {
  const synthesis = environment?.speechSynthesis;
  const Utterance = environment?.SpeechSynthesisUtterance;
  const supported = Boolean(synthesis && typeof synthesis.speak === "function" &&
    typeof synthesis.cancel === "function" && typeof Utterance === "function");
  let current = null;
  let destroyed = false;

  function notifyState(state) {
    try { onState(state); } catch {}
  }

  function stop() {
    if (!supported || destroyed) return { ok: false, reason: "unavailable" };
    try {
      synthesis.cancel();
      current = null;
      notifyState("cancelled");
      return { ok: true };
    } catch {
      notifyState("error");
      return { ok: false, reason: "stop_failed" };
    }
  }

  function speak(value, { language } = {}) {
    if (!supported || destroyed) return { ok: false, reason: "unsupported" };
    const text = normalizeDharmSpeechText(value);
    if (!text) return { ok: false, reason: "empty_text" };
    try {
      synthesis.cancel();
      const utterance = new Utterance(text);
      const detectedLanguage = typeof language === "string" && /^[a-z]{2,3}(?:-[A-Z]{2})?$/.test(language)
        ? language
        : environment?.navigator?.language || "hi-IN";
      utterance.lang = detectedLanguage;
      utterance.rate = 1;
      utterance.pitch = 1;
      utterance.volume = 1;
      utterance.onstart = () => { if (current === utterance) notifyState("speaking"); };
      utterance.onend = () => { if (current === utterance) { current = null; notifyState("idle"); } };
      utterance.onerror = event => {
        if (current !== utterance) return;
        current = null;
        notifyState("error");
        try { onError(String(event?.error || "speech_failed")); } catch {}
      };
      current = utterance;
      synthesis.speak(utterance);
      return { ok: true };
    } catch {
      current = null;
      notifyState("error");
      return { ok: false, reason: "speech_failed" };
    }
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    try { if (supported) synthesis.cancel(); } catch {}
    current = null;
    notifyState("idle");
  }

  return Object.freeze({ supported, speak, stop, destroy });
}
