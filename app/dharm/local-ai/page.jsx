"use client";

import { useEffect, useRef, useState } from "react";

const MODEL_ID = "Qwen2.5-0.5B-Instruct-q4f16_1-MLC";
const RUNTIME_TIMEOUT_MS = 60_000;
const MODEL_STALL_TIMEOUT_MS = 90_000;
const MODEL_LOAD_TIMEOUT_MS = 8 * 60_000;

// Conservative decoding defaults for this small instruction model. WebLLM 0.2.89
// supports all four controls on chat.completions.create.
const GENERATION_OPTIONS = Object.freeze({
  temperature: 0.25,
  top_p: 0.85,
  repetition_penalty: 1.12,
  frequency_penalty: 0.35,
  presence_penalty: 0.05,
  max_tokens: 192,
});

const SYSTEM_PROMPT = `तुम DHARM AI हो।
उत्तर के नियम:
1. उपयोगकर्ता की भाषा में जवाब दो। हिंदी प्रश्न का उत्तर सरल, स्वाभाविक हिंदी में दो।
2. पहले प्रश्न को समझो और केवल उसी का उत्तर दो। प्रश्न में परिचय न माँगा हो तो परिचय मत दो।
3. सामान्य प्रश्न का उत्तर अधिकतम 2 छोटे वाक्यों में दो। सूची केवल तभी बनाओ जब उपयोगकर्ता सूची माँगे।
4. एक बात केवल एक बार कहो। वाक्य, पंक्ति या उदाहरण दोहराना मना है।
5. बिना अर्थ वाले शब्द, अधूरे वाक्य और काल्पनिक तथ्य मत बनाओ।
6. यदि निश्चित उत्तर नहीं पता तो लिखो: "मुझे इसकी पक्की जानकारी नहीं है।"
7. अपने बारे में पूछे जाने पर कहो कि तुम DHARM AI का स्थानीय Qwen मॉडल हो और पहले से लोड होने पर डिवाइस पर बिना इंटरनेट जवाब बना सकते हो।
8. इस mode में web search, tools और internet access नहीं हैं।`;

function trimRepeatedSentences(text) {
  const parts = text.match(/[\\s\\S]*?(?:[.!?।]+(?=\\s|$)|\\n+|$)/g) || [text];
  const seen = new Set();
  let clean = "";
  for (const part of parts) {
    const key = part.toLocaleLowerCase("hi").replace(/[\\p{P}\\p{S}\\s]+/gu, " ").trim();
    if (key.length >= 18 && seen.has(key)) break;
    if (key.length >= 18) seen.add(key);
    clean += part;
  }
  return clean.trimEnd();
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
      setProgress("Model browser के WebGPU runtime में लोड होगा। पहली बार Hugging Face से लगभग 945 MB model assets डाउनलोड होंगे।");
      let rejectStall;
      const stallPromise = new Promise((_, reject) => { rejectStall = reject; });
      const initPromise = webllm.CreateMLCEngine(MODEL_ID, {
        initProgressCallback: (report) => {
          if (!mountedRef.current) return;
          clearTimeout(stallTimer);
          setProgress(report?.text || "Model initialization आगे बढ़ रही है…");
          setStatus("Downloading / loading model…");
          stallTimer = setTimeout(() => {
            rejectStall(new Error("90 सेकंड से model progress नहीं आई। CDN/network request अटक सकती है; model load रोक दिया गया।"));
          }, MODEL_STALL_TIMEOUT_MS);
        },
      });
      const timeoutPromise = new Promise((_, reject) => {
        loadTimer = setTimeout(() => reject(new Error("Model load ने 8 मिनट की सीमा पार कर दी। Browser tab या device memory की सीमा हो सकती है।")), MODEL_LOAD_TIMEOUT_MS);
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
      if (mountedRef.current) setBusy(false);
    }
  }

  async function generate() {
    const text = prompt.trim();
    if (!text || !engineRef.current || busy) return;
    setBusy(true); setError(""); setOutput(""); setMetrics(null); setStatus("Generating locally…");
    const started = performance.now();
    let firstTokenAt = null;
    try {
      const stream = await engineRef.current.chat.completions.create({
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: text },
        ],
        ...GENERATION_OPTIONS,
        stream: true,
      });
      let full = "";
      let repetitionStopped = false;
      let receivedChunks = 0;
      for await (const chunk of stream) {
        receivedChunks += 1;
        const delta = chunk?.choices?.[0]?.delta;
        const rawContent = delta?.content;
        const token = typeof rawContent === "string"
          ? rawContent
          : Array.isArray(rawContent)
            ? rawContent.map((part) => typeof part?.text === "string" ? part.text : "").join("")
            : "";
        if (token.length > 0) {
          if (firstTokenAt === null) firstTokenAt = performance.now();
          full += token;
          const cleaned = trimRepeatedSentences(full);
          if (cleaned.length < full.trimEnd().length) {
            full = cleaned;
            repetitionStopped = true;
            try { await engineRef.current?.interruptGenerate?.(); } catch {}
            if (mountedRef.current) setOutput(full);
            break;
          }
          if (mountedRef.current) setOutput(full);
        }
      }
      const ended = performance.now();
      if (!full.trim()) {
        const detail = receivedChunks === 0
          ? "मॉडल ने कोई response chunk नहीं भेजा।"
          : "मॉडल ने stream समाप्त की, लेकिन उसमें पढ़ने योग्य text नहीं आया।";
        throw new Error(`${detail} Model को Unload करके दोबारा Load करें। यदि समस्या बनी रहे तो इस local model/runtime की generation compatibility ठीक करनी होगी।`);
      }
      if (mountedRef.current) {
        setMetrics({ firstTokenMs: firstTokenAt === null ? null : Math.round(firstTokenAt - started), totalMs: Math.round(ended - started), characters: full.length });
        setStatus(repetitionStopped ? "Stopped repeated output — local only" : "Generation complete — local only");
      }
    } catch (e) {
      if (mountedRef.current) {
        setStatus("Generation failed");
        setError(String(e?.message || e));
      }
    } finally {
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
      <p>Experimental on-device inference. Model: <strong>{MODEL_ID}</strong> (about 945 MB estimated GPU memory; additional runtime memory is required).</p>
      <section style={{ border: "1px solid #d8deea", borderRadius: 14, padding: 16, margin: "18px 0" }}>
        <strong>Status: {status}</strong>
        {progress && <p aria-live="polite">{progress}</p>}
        <p style={{ fontSize: 13, color: "#596579" }}>First load downloads model assets. Keep this page open, use Wi-Fi, and ensure sufficient free storage. Runtime CDN timeout: 60 seconds; model progress watchdog: 90 seconds; total model load limit: 8 minutes. This compatibility mode runs WebLLM on the page thread because Android failed to load the external worker module; the page may become less responsive during generation.</p>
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
      {metrics && <p>First token: {metrics.firstTokenMs ?? "N/A"} ms · Total: {metrics.totalMs} ms · Output: {metrics.characters} characters</p>}
      {error && <pre role="alert" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", color: "#a12d36", background: "#fff1f1", padding: 12, borderRadius: 10 }}>{error}</pre>}
      <p style={{ marginTop: 22, fontSize: 13, color: "#596579" }}>Privacy boundary: this page does not call the DHARM AI chat API, Groq, or any paid inference endpoint. Initial model/runtime files are downloaded from their public hosts; prompts and generated text stay in the browser runtime. Local mode has no web search, agent tools, or hosted fallback.</p>
      <p style={{ fontSize: 13, color: "#596579" }}>A successful load is not yet a device PASS. Repeat Hindi and English prompts, close and reopen the page, test airplane mode after the first load, and run several prompts to check stability. This 0.5B model remains experimental; better decoding can reduce repetition but cannot guarantee fluent Hindi for every prompt.</p>
      <a href="/dharm/local-ai-check">Open device preflight report</a>
    </main>
  );
}

const buttonStyle = { padding: "11px 16px", border: 0, borderRadius: 9, background: "#18243a", color: "#fff", fontWeight: 600, cursor: "pointer" };
