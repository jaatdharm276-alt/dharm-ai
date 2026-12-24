"use client";

import { useEffect, useRef, useState } from "react";

const MODEL_ID = "Qwen2.5-1.5B-Instruct-q4f16_1-MLC";
const RUNTIME_TIMEOUT_MS = 60_000;
const MODEL_STALL_TIMEOUT_MS = 5 * 60_000;
const MODEL_LOAD_TIMEOUT_MS = 20 * 60_000;

// Balanced decoding for the larger 1.5B instruction model.
const GENERATION_OPTIONS = Object.freeze({
  temperature: 0.65,
  top_p: 0.9,
  repetition_penalty: 1.08,
  frequency_penalty: 0,
  presence_penalty: 0,
  max_tokens: 192,
});

const SYSTEM_PROMPT = `तुम DHARM AI हो। उपयोगकर्ता की भाषा में सीधा, सही और स्वाभाविक उत्तर दो। हिंदी में पूछे जाने पर सरल हिंदी में जवाब दो। प्रश्न का उत्तर 2-4 छोटे वाक्यों में दो। कोई शब्द या वाक्य न दोहराओ। अधूरी या अर्थहीन बात मत लिखो। जानकारी निश्चित न हो तो साफ बताओ। तुम Qwen पर आधारित स्थानीय मॉडल हो; पहले से लोड होने के बाद बिना इंटरनेट डिवाइस पर जवाब बनाते हो। इस mode में web search या online tools उपलब्ध नहीं हैं।`;

function trimRepeatedSentences(text) {
  const parts = [];
  let current = "";
  for (const character of text) {
    current += character;
    if (".!?।".includes(character)) {
      parts.push(current.trim());
      current = "";
    }
  }
  if (current.trim()) parts.push(current.trim());

  const seen = new Set();
  const clean = [];
  for (const part of parts) {
    const key = Array.from(part.toLocaleLowerCase("hi"))
      .filter((character) => character.trim() && !".,!?।;:\"'()[]{}".includes(character))
      .join("");
    if (key.length >= 18 && seen.has(key)) break;
    if (key.length >= 18) seen.add(key);
    clean.push(part);
  }
  return clean.join(" ").trim();
}

export default function LocalAiRuntimePage() {
  const engineRef = useRef(null);
  const mountedRef = useRef(false);
  const [status, setStatus] = useState("Not loaded");
  const [progress, setProgress] = useState("");
  const [prompt, setPrompt] = useState("नमस्ते DHARM AI! अपना परिचय दो और हिंदी में बताओ कि तुम offline कैसे काम करते हो।");
  const [output, setOutput] = useState("");
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [metrics, setMetrics] = useState(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      try { engineRef.current?.unload?.(); } catch {}
    };
  }, []);

  async function loadModel() {
    if (busy || loaded) return;
    setBusy(true);
    setError("");
    setStatus("Checking WebGPU…");
    setProgress("Checking secure context and GPU capability.");
    let stallTimer = null;
    let loadTimer = null;
    let runtimeTimer = null;
    let restoreFetch = null;
    try {
      if (!window.isSecureContext || !navigator.gpu) {
        throw new Error("HTTPS और WebGPU support वाला browser (पहले Chrome Android) जरूरी है।");
      }
      const adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
      if (!adapter) throw new Error("Browser ने WebGPU adapter नहीं दिया।");
      const device = await adapter.requestDevice();
      const maxBuffer = adapter.limits?.maxStorageBufferBindingSize ?? 0;
      device.destroy();
      if (!maxBuffer) throw new Error("GPU storage-buffer capability पढ़ी नहीं जा सकी।");

      setStatus("Loading WebLLM runtime…");
      setProgress("Runtime CDN से JavaScript लोड हो रही है…");
      const runtimePromise = import(/* webpackIgnore: true */ "https://esm.run/@mlc-ai/web-llm@0.2.89");
      const webllm = await Promise.race([
        runtimePromise,
        new Promise((_, reject) => {
          runtimeTimer = setTimeout(() => reject(new Error("WebLLM runtime CDN से 60 सेकंड में response नहीं मिला।")), RUNTIME_TIMEOUT_MS);
        }),
      ]);
      clearTimeout(runtimeTimer);
      runtimeTimer = null;

      if (typeof webllm.CreateMLCEngine !== "function") {
        throw new Error("WebLLM CDN bundle में CreateMLCEngine API उपलब्ध नहीं है।");
      }
      setStatus("Downloading model assets…");
      setProgress("Model browser के WebGPU runtime में लोड होगा। पहली बार लगभग 1.6 GB model assets डाउनलोड होंगे। सफलतापूर्वक cached files अगली बार दोबारा डाउनलोड नहीं होंगी; network failure पर केवल failed request retry होगी।");
      let rejectStall;
      const stallPromise = new Promise((_, reject) => { rejectStall = reject; });
      if (!webllm.prebuiltAppConfig) {
        throw new Error("इस WebLLM runtime में prebuiltAppConfig उपलब्ध नहीं है; सुरक्षित cache configuration लागू नहीं हो सकी।");
      }

      // Android Chrome's Cache API has failed while storing large Hugging Face
      // shards (Cache.add network error). Use WebLLM's supported IndexedDB
      // artifact cache instead, while preserving its complete prebuilt model list.
      const appConfig = {
        ...webllm.prebuiltAppConfig,
        cacheBackend: "indexeddb",
      };

      // Retry transient CDN/Hugging Face fetch failures. WebLLM's IndexedDB
      // cache remains enabled, so successfully stored shards are reused; only a
      // failed network request is retried. Never clear or recreate the cache.
      const originalFetch = window.fetch.bind(window);
      const retryingFetch = async (...args) => {
        let lastError;
        for (let attempt = 0; attempt < 4; attempt += 1) {
          try {
            const response = await originalFetch(...args);
            if (response.ok || response.status < 500 && response.status !== 429) return response;
            lastError = new Error(`Download HTTP ${response.status}`);
          } catch (fetchError) {
            lastError = fetchError;
          }
          if (attempt < 3) {
            const delayMs = Math.min(1500 * (2 ** attempt), 12000);
            setProgress(`Network hiccup — उसी model file को retry कर रहे हैं (${attempt + 2}/4)। पहले से cached files सुरक्षित रहेंगी।`);
            await new Promise((resolve) => setTimeout(resolve, delayMs));
          }
        }
        throw lastError || new Error("Model file download failed after retries.");
      };

      window.fetch = retryingFetch;
      restoreFetch = () => { window.fetch = originalFetch; };
      const initPromise = webllm.CreateMLCEngine(MODEL_ID, {
        appConfig,
        initProgressCallback: (report) => {
          if (!mountedRef.current) return;
          clearTimeout(stallTimer);
          setProgress(report?.text || "Model initialization आगे बढ़ रही है…");
          setStatus("Downloading / loading model…");
          stallTimer = setTimeout(() => {
            rejectStall(new Error("5 मिनट से model progress नहीं आई। पहले से cached model files सुरक्षित हैं; नेटवर्क स्थिर होने पर केवल missing file retry होगी।"));
          }, MODEL_STALL_TIMEOUT_MS);
        },
      });
      const timeoutPromise = new Promise((_, reject) => {
        loadTimer = setTimeout(() => reject(new Error("Model load ने 20 मिनट की सीमा पार कर दी। पहले से cached files नहीं हटाई गईं; नेटवर्क या device memory की सीमा हो सकती है।")), MODEL_LOAD_TIMEOUT_MS);
      });
      const engine = await Promise.race([initPromise, stallPromise, timeoutPromise]);
      if (!mountedRef.current) {
        await engine.unload?.();
        return;
      }
      engineRef.current = engine;
      setLoaded(true);
      setStatus("Model ready — on-device");
      setProgress("Model पूरी तरह लोड हो गया है। अब Generate on this device दबाएँ।");
    } catch (e) {
      setStatus("Load failed");
      setError(String(e?.message || e));
    } finally {
      clearTimeout(stallTimer);
      clearTimeout(loadTimer);
      clearTimeout(runtimeTimer);
      restoreFetch?.();
      if (mountedRef.current) setBusy(false);
    }
  }

  async function generate() {
    const text = prompt.trim();
    const engine = engineRef.current;
    if (!text || !engine || busy) return;

    setBusy(true);
    setError("");
    setOutput("");
    setMetrics(null);
    setStatus("Generating locally…");
    setProgress("एक ही loaded model पर generation चल रही है; कोई model download नहीं होगा।");
    const started = performance.now();
    let generationTimer = null;

    try {
      const request = {
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: text },
        ],
        ...GENERATION_OPTIONS,
        stream: false,
      };

      // Keep one generation request only. The previous automatic retry could
      // silently run a second full inference after a blank first result, doubling
      // device work and making the real failure harder to diagnose.
      const completionPromise = engine.chat.completions.create(request);
      const timeoutPromise = new Promise((_, reject) => {
        generationTimer = setTimeout(
          () => reject(new Error("Generation 120 सेकंड से अधिक चली। Model loaded है; यह download failure नहीं है।")),
          120_000,
        );
      });
      const response = await Promise.race([completionPromise, timeoutPromise]);
      const choice = response?.choices?.[0];
      const message = choice?.message;
      const rawContent = message?.content;
      const full = typeof rawContent === "string"
        ? rawContent.trim()
        : Array.isArray(rawContent)
          ? rawContent.map((part) => typeof part?.text === "string" ? part.text : "").join("").trim()
          : "";

      if (!full) {
        const finishReason = choice?.finish_reason || "not provided";
        const role = message?.role || "not provided";
        const responseModel = response?.model || "not provided";
        const responseId = response?.id || "not provided";
        throw new Error(
          `Model loaded है, लेकिन WebLLM ने खाली assistant content लौटाया। finish_reason=${finishReason}; role=${role}; response_model=${responseModel}; response_id=${responseId}; choices=${Array.isArray(response?.choices) ? response.choices.length : 0}. यह download failure नहीं है।`,
        );
      }

      const cleaned = trimRepeatedSentences(full);
      if (cleaned.trim().length < 2) {
        throw new Error("मॉडल ने text लौटाया, लेकिन repetition guard के बाद उपयोगी उत्तर नहीं बचा।");
      }

      const ended = performance.now();
      if (mountedRef.current) {
        setOutput(cleaned);
        setMetrics({
          firstTokenMs: null,
          totalMs: Math.round(ended - started),
          characters: cleaned.length,
          finishReason: choice?.finish_reason || "unknown",
          model: response?.model || MODEL_ID,
        });
        setStatus("Generation complete — local only");
        setProgress("उत्तर उसी पहले से loaded model से बना है।");
      }
    } catch (e) {
      if (mountedRef.current) {
        setStatus("Generation failed — model remains loaded");
        setProgress("Model download/cache को नहीं छुआ गया। नीचे generation का diagnostic है।");
        setError(String(e?.message || e));
      }
    } finally {
      clearTimeout(generationTimer);
      if (mountedRef.current) setBusy(false);
    }
  }

  async function stopGeneration() {
    try { await engineRef.current?.interruptGenerate?.(); } catch {}
    setBusy(false);
    setStatus("Generation interrupted");
  }

  async function unloadModel() {
    setBusy(true);
    try { await engineRef.current?.unload?.(); } catch {}
    engineRef.current = null;
    setLoaded(false); setBusy(false); setStatus("Model unloaded"); setProgress("");
  }

  return (
    <main style={{ maxWidth: 820, margin: "0 auto", padding: "24px 16px", color: "#172033" }}>
      <h1>DHARM AI — Local AI Runtime</h1>
      <p>Experimental on-device inference. Model: <strong>{MODEL_ID}</strong> (about 1.6 GB estimated GPU memory; additional runtime memory is required).</p>
      <section style={{ border: "1px solid #d8deea", borderRadius: 14, padding: 16, margin: "18px 0" }}>
        <strong>Status: {status}</strong>
        {progress && <p aria-live="polite">{progress}</p>}
        <p style={{ fontSize: 13, color: "#596579" }}>First load downloads model assets. Keep this page open, use Wi-Fi, and ensure sufficient free storage. Runtime CDN timeout: 60 seconds; model progress watchdog: 5 minutes; total model load limit: 20 minutes. Android compatibility mode uses WebLLM on the page thread. Model files are cached in browser IndexedDB to avoid Cache API Cache.add failures; first download still requires a stable connection.</p>
        <button onClick={loadModel} disabled={busy || loaded} style={buttonStyle}>{busy && !loaded ? "Please wait…" : "Load local model"}</button>
        {loaded && <button onClick={unloadModel} disabled={busy} style={{ ...buttonStyle, background: "#5b6472", marginLeft: 8 }}>Unload model</button>}
      </section>
      <label htmlFor="local-prompt"><strong>Prompt</strong></label>
      <textarea id="local-prompt" value={prompt} onChange={e => setPrompt(e.target.value)} rows={4} maxLength={4000} style={{ display: "block", width: "100%", boxSizing: "border-box", padding: 12, marginTop: 8, border: "1px solid #cbd3df", borderRadius: 10, font: "inherit" }} />
      <div style={{ marginTop: 12 }}>
        <button onClick={generate} disabled={!loaded || busy || !prompt.trim()} style={buttonStyle}>Generate on this device</button>
        {busy && loaded && <button onClick={stopGeneration} style={{ ...buttonStyle, background: "#a12d36", marginLeft: 8 }}>Stop</button>}
      </div>
      {output && <section aria-live="polite" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", border: "1px solid #d8deea", borderRadius: 12, padding: 16, marginTop: 18 }}>{output}</section>}
      {metrics && <p>First token: {metrics.firstTokenMs ?? "N/A"} ms · Total: {metrics.totalMs} ms · Output: {metrics.characters} characters · Finish: {metrics.finishReason} · Model: {metrics.model}</p>}
      {error && <pre role="alert" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", color: "#a12d36", background: "#fff1f1", padding: 12, borderRadius: 10 }}>{error}</pre>}
      <p style={{ marginTop: 22, fontSize: 13, color: "#596579" }}>Privacy boundary: this page does not call the DHARM AI chat API, Groq, or any paid inference endpoint. Initial model/runtime files are downloaded from their public hosts and model artifacts are cached in browser IndexedDB; prompts and generated text stay in the browser runtime. Local mode has no web search, agent tools, or hosted fallback.</p>
      <p style={{ fontSize: 13, color: "#596579" }}>A successful load is not yet a device PASS. Repeat Hindi and English prompts, close and reopen the page, test airplane mode after the first load, and run several prompts to check stability. This 1.5B model remains experimental; better decoding can reduce repetition but cannot guarantee fluent Hindi for every prompt.</p>
      <a href="/dharm/local-ai-check">Open device preflight report</a>
    </main>
  );
}

const buttonStyle = { padding: "11px 16px", border: 0, borderRadius: 9, background: "#18243a", color: "#fff", fontWeight: 600, cursor: "pointer" };
