"use client";

import { useEffect, useRef, useState } from "react";

const MODEL_ID = "Qwen2.5-0.5B-Instruct-q4f16_1-MLC";
const WORKER_URL = "/local-ai-webllm-worker.js";
const RUNTIME_TIMEOUT_MS = 60_000;
const MODEL_STALL_TIMEOUT_MS = 90_000;
const MODEL_LOAD_TIMEOUT_MS = 8 * 60_000;

export default function LocalAiRuntimePage() {
  const engineRef = useRef(null);
  const workerRef = useRef(null);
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
      try { workerRef.current?.terminate?.(); } catch {}
    };
  }, []);

  async function loadModel() {
    if (busy || loaded) return;
    setBusy(true);
    setError("");
    setStatus("Checking WebGPU…");
    setProgress("Checking secure context and GPU capability.");
    let worker = null;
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
          runtimeTimer = setTimeout(() => reject(new Error("WebLLM runtime CDN से 60 सेकंड में response नहीं मिला। नेटवर्क/CDN या browser module loading में रुकावट है।")), RUNTIME_TIMEOUT_MS);
        }),
      ]);
      clearTimeout(runtimeTimer);
      runtimeTimer = null;

      worker = new Worker(WORKER_URL, { type: "module", name: "dharm-local-ai" });
      workerRef.current = worker;
      setStatus("Starting model worker…");
      setProgress("Worker शुरू हो गया है। Model metadata और files की पहली progress का इंतजार है…");

      let rejectWorkerFailure;
      const workerFailure = new Promise((_, reject) => { rejectWorkerFailure = reject; });
      worker.addEventListener("error", (event) => {
        event.preventDefault?.();
        rejectWorkerFailure(new Error(`Local AI worker error: ${event.message || "module load/worker execution failed"}`));
      }, { once: true });
      worker.addEventListener("messageerror", () => {
        rejectWorkerFailure(new Error("Local AI worker से message पढ़ा नहीं जा सका।"));
      }, { once: true });

      setStatus("Downloading model assets…");
      setProgress("Hugging Face से model files डाउनलोड हो रही हैं। Progress न आने पर 90 सेकंड में स्पष्ट error मिलेगा।");
      const initPromise = webllm.CreateWebWorkerMLCEngine(worker, MODEL_ID, {
        initProgressCallback: (report) => {
          if (!mountedRef.current) return;
          clearTimeout(stallTimer);
          const message = report?.text || "Model initialization आगे बढ़ रही है…";
          setProgress(message);
          setStatus("Downloading / loading model…");
          stallTimer = setTimeout(() => {
            rejectWorkerFailure(new Error("Model download में 90 सेकंड से कोई progress नहीं आई। संभवतः Hugging Face storage/CDN request अटकी है या browser ने request रोक दी है।"));
          }, MODEL_STALL_TIMEOUT_MS);
        },
      });
      const timeoutPromise = new Promise((_, reject) => {
        loadTimer = setTimeout(() => reject(new Error("Model load ने 8 मिनट की सीमा पार कर दी। कोई अनंत loading नहीं चलेगी; नेटवर्क/CDN या device memory की जाँच जरूरी है।")), MODEL_LOAD_TIMEOUT_MS);
      });
      const engine = await Promise.race([initPromise, workerFailure, timeoutPromise]);
      if (!mountedRef.current) {
        await engine.unload?.();
        worker.terminate();
        return;
      }
      engineRef.current = engine;
      setLoaded(true);
      setStatus("Model ready — on-device");
      setProgress("Model पूरी तरह लोड हो गया है। अब Generate on this device दबाएँ।");
    } catch (e) {
      worker?.terminate?.();
      if (workerRef.current === worker) workerRef.current = null;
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
          { role: "system", content: "You are DHARM AI, a small on-device assistant. Reply in the user's language, usually Hindi/Hinglish. Be honest about uncertainty. You have no tools and no internet access in local mode." },
          { role: "user", content: text },
        ],
        temperature: 0.5,
        max_tokens: 384,
        stream: true,
      });
      let full = "";
      for await (const chunk of stream) {
        const token = chunk.choices?.[0]?.delta?.content || "";
        if (token) {
          if (firstTokenAt === null) firstTokenAt = performance.now();
          full += token;
          if (mountedRef.current) setOutput(full);
        }
      }
      const ended = performance.now();
      if (mountedRef.current) {
        setMetrics({ firstTokenMs: firstTokenAt === null ? null : Math.round(firstTokenAt - started), totalMs: Math.round(ended - started), characters: full.length });
        setStatus("Generation complete — local only");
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
    workerRef.current?.terminate?.();
    workerRef.current = null;
    setLoaded(false); setBusy(false); setStatus("Model unloaded"); setProgress("");
  }

  return (
    <main style={{ maxWidth: 820, margin: "0 auto", padding: "24px 16px", color: "#172033" }}>
      <h1>DHARM AI — Local AI Runtime</h1>
      <p>Experimental on-device inference. Model: <strong>{MODEL_ID}</strong> (about 945 MB estimated GPU memory; additional runtime memory is required).</p>
      <section style={{ border: "1px solid #d8deea", borderRadius: 14, padding: 16, margin: "18px 0" }}>
        <strong>Status: {status}</strong>
        {progress && <p aria-live="polite">{progress}</p>}
        <p style={{ fontSize: 13, color: "#596579" }}>First load downloads model assets. Keep this page open, use Wi-Fi, and ensure sufficient free storage. Runtime CDN timeout: 60 seconds; stalled model progress: 90 seconds; total model load limit: 8 minutes. A timeout now reports an error instead of spinning forever.</p>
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
      <p style={{ marginTop: 22, fontSize: 13, color: "#596579" }}>Privacy boundary: this page does not call the DHARM AI chat API, Groq, or any paid inference endpoint. Initial model/runtime files are downloaded from their public hosts; prompts and generated text stay in the browser worker. Local mode has no web search, agent tools, or hosted fallback.</p>
      <p style={{ fontSize: 13, color: "#596579" }}>A successful load is not yet a device PASS. Repeat Hindi and English prompts, close and reopen the page, test airplane mode after the first load, and run several prompts to check stability.</p>
      <a href="/dharm/local-ai-check">Open device preflight report</a>
    </main>
  );
}

const buttonStyle = { padding: "11px 16px", border: 0, borderRadius: 9, background: "#18243a", color: "#fff", fontWeight: 600, cursor: "pointer" };
