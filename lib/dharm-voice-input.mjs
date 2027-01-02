import { mergeRecognizedSegments } from "./orion-voice.mjs";

function normalizeLanguage(value) {
  if (typeof value !== "string") return "hi-IN";
  const language = value.trim().slice(0, 35);
  return /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(language) ? language : "hi-IN";
}

/**
 * Browser-native push-to-talk adapter. It never sends or executes a command;
 * finalized transcript text is returned to the editable composer.
 */
export function createDharmVoiceInputAdapter({
  environment = globalThis,
  language = "hi-IN",
  onTranscript,
  onState,
  onError,
} = {}) {
  const Recognition = environment?.SpeechRecognition || environment?.webkitSpeechRecognition;
  const callbacks = { onTranscript, onState, onError };
  let recognition = null;
  let listening = false;
  let lastDeliveredTranscript = "";
  let destroyed = false;

  function notifyState(state) {
    listening = state === "listening";
    try { callbacks.onState?.(state); } catch {}
  }

  function notifyError(error) {
    const code = typeof error?.error === "string" ? error.error.slice(0, 64) : "unknown";
    try { callbacks.onError?.(code); } catch {}
  }

  function start() {
    if (destroyed) return { ok: false, reason: "adapter_destroyed" };
    if (!Recognition) return { ok: false, reason: "unsupported" };
    if (recognition) return { ok: false, reason: "already_active" };
    lastDeliveredTranscript = "";

    let instance;
    try {
      instance = new Recognition();
      instance.lang = normalizeLanguage(language);
      instance.continuous = false;
      instance.interimResults = true;
      instance.onstart = () => notifyState("listening");
      instance.onresult = event => {
        const results = Array.from(event?.results || []);
        const finalized = results
          .filter(result => result?.isFinal === true)
          .map(result => result?.[0]?.transcript || "");
        const transcript = mergeRecognizedSegments(finalized);
        if (!transcript || transcript === lastDeliveredTranscript) return;

        const delta = transcript.startsWith(lastDeliveredTranscript)
          ? transcript.slice(lastDeliveredTranscript.length).trim()
          : transcript;
        lastDeliveredTranscript = transcript;
        if (delta) {
          try { callbacks.onTranscript?.(delta, { transcript, isFinal: true }); } catch {}
        }
      };
      instance.onerror = event => {
        notifyError(event);
        if (event?.error === "aborted" || event?.error === "no-speech") notifyState("idle");
        else notifyState("error");
      };
      instance.onend = () => {
        if (recognition === instance) recognition = null;
        notifyState("idle");
      };
      recognition = instance;
      instance.start();
      return { ok: true };
    } catch (error) {
      recognition = null;
      notifyState("error");
      notifyError({ error: error?.name || "start-failed" });
      return { ok: false, reason: error?.name || "start_failed" };
    }
  }

  function stop() {
    if (!recognition || !listening) return { ok: false, reason: "not_listening" };
    try {
      notifyState("transcribing");
      recognition.stop();
      return { ok: true };
    } catch (error) {
      notifyError({ error: error?.name || "stop-failed" });
      notifyState("error");
      return { ok: false, reason: error?.name || "stop_failed" };
    }
  }

  function abort() {
    const instance = recognition;
    if (!instance) {
      notifyState("idle");
      return { ok: false, reason: "not_started" };
    }
    recognition = null;
    instance.onresult = null;
    instance.onerror = null;
    instance.onend = null;
    instance.onstart = null;
    try { instance.abort(); } catch {}
    lastDeliveredTranscript = "";
    notifyState("idle");
    return { ok: true };
  }

  function destroy() {
    if (destroyed) return;
    abort();
    destroyed = true;
  }

  return Object.freeze({
    supported: Boolean(Recognition),
    start,
    stop,
    abort,
    destroy,
    getState: () => listening ? "listening" : "idle",
  });
}
