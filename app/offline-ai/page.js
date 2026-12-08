"use client";

import { useRef, useState } from "react";

const MODEL_ID = "Llama-3.2-1B-Instruct-q4f16_1-MLC";
const SYSTEM_PROMPT = "You are ORION AI, a helpful local assistant. Reply in the language the user uses, including Hindi and Hinglish. You are running fully on this device. You do not have live internet access in Local mode. Be honest about limitations.";

export default function OfflineAIPage() {
  const [status, setStatus] = useState("not-loaded");
  const [progress, setProgress] = useState(0);
  const [progressText, setProgressText] = useState("Model अभी डाउनलोड नहीं हुआ है।");
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const engineRef = useRef(null);
  const workerRef = useRef(null);

  async function loadModel() {
    if (busy || engineRef.current) return;
    setBusy(true); setError(""); setStatus("checking"); setProgress(0);
    try {
      if (!navigator.onLine) throw new Error("पहली बार मॉडल डाउनलोड करने के लिए इंटरनेट चाहिए। डाउनलोड पूरा होने के बाद चैट ऑफलाइन चलेगी।");
      if (!navigator.gpu) throw new Error("इस browser में WebGPU उपलब्ध नहीं है। Chrome अपडेट करें या WebGPU support वाला device/browser इस्तेमाल करें।");
      const adapter = await navigator.gpu.requestAdapter();
      if (!adapter) throw new Error("WebGPU adapter नहीं मिला। इस डिवाइस पर local inference उपलब्ध नहीं है।");
      setStatus("downloading"); setProgressText("Local model और runtime डाउनलोड हो रहे हैं…");
      const webllm = await import(/* webpackIgnore: true */ "https://esm.run/@mlc-ai/web-llm@0.2.89");
      const worker = new Worker("/offline-webllm-worker.js", { type: "module" });
      workerRef.current = worker;
      const engine = await webllm.CreateWebWorkerMLCEngine(worker, MODEL_ID, {
        initProgressCallback: (report) => {
          const value = Number(report?.progress);
          if (Number.isFinite(value)) setProgress(Math.max(0, Math.min(100, Math.round(value * 100))));
          if (report?.text) setProgressText(String(report.text));
        },
      });
      engineRef.current = engine;
      setStatus("ready"); setProgress(100); setProgressText("Model तैयार है। अब इंटरनेट बंद करके भी चैट कर सकते हैं।");
    } catch (cause) {
      workerRef.current?.terminate(); workerRef.current = null;
      setStatus("error"); setError(cause?.message || "Local model load नहीं हो पाया।");
    } finally { setBusy(false); }
  }

  async function sendMessage(event) {
    event?.preventDefault();
    const prompt = input.trim();
    if (!prompt || busy || !engineRef.current) return;
    const next = [...messages, { role: "user", content: prompt }];
    setMessages([...next, { role: "assistant", content: "" }]); setInput(""); setBusy(true); setError("");
    try {
      const stream = await engineRef.current.chat.completions.create({
        messages: [{ role: "system", content: SYSTEM_PROMPT }, ...next],
        temperature: 0.7, max_tokens: 512, stream: true,
      });
      let answer = "";
      for await (const chunk of stream) {
        answer += chunk.choices?.[0]?.delta?.content || "";
        setMessages([...next, { role: "assistant", content: answer }]);
      }
    } catch (cause) {
      setError(cause?.message || "Local generation failed.");
      setMessages(next);
    } finally { setBusy(false); }
  }

  const ready = status === "ready";
  return (
    <main style={{ minHeight: "100vh", background: "#fff", color: "#18324b", padding: "22px 14px 36px", fontFamily: "Arial,sans-serif" }}>
      <div style={{ maxWidth: 760, margin: "0 auto" }}>
        <a href="/" style={{ color: "#087bc3", textDecoration: "none", fontWeight: 700 }}>← ORION AI</a>
        <h1 style={{ margin: "20px 0 6px" }}>ORION Offline AI</h1>
        <p style={{ color: "#61758b", lineHeight: 1.6 }}>Local model: Llama 3.2 1B · WebGPU · Device-only inference</p>
        <section style={{ border: "1px solid #dce8f3", borderRadius: 16, padding: 16, margin: "16px 0", background: "#f8fbff" }}>
          <strong>{ready ? "Local AI तैयार है" : "पहले Local Model डाउनलोड करें"}</strong>
          <p style={{ color: "#61758b", fontSize: 13, lineHeight: 1.55 }}>पहली बार लगभग 1 GB से अधिक model/runtime data डाउनलोड होगा। केवल नीचे बटन दबाने पर डाउनलोड शुरू होगा। Model browser storage में cache होगा; अगली बार उपलब्ध cache से load होगा।</p>
          <div style={{ height: 8, background: "#e4edf6", borderRadius: 8, overflow: "hidden" }}><div style={{ width: `${progress}%`, height: "100%", background: "#1688d8", transition: "width .2s" }} /></div>
          <p aria-live="polite" style={{ fontSize: 12, color: "#526b83" }}>{progressText} {progress ? `${progress}%` : ""}</p>
          {!ready && <button type="button" onClick={loadModel} disabled={busy} style={{ border: 0, borderRadius: 10, padding: "12px 16px", background: busy ? "#91b7d5" : "#087bc3", color: "#fff", fontWeight: 700 }}>{busy ? "तैयार हो रहा है…" : "Download & Load Local AI"}</button>}
          {ready && <span style={{ color: "#16804a", fontWeight: 700 }}>● Model loaded locally</span>}
        </section>
        <section style={{ border: "1px solid #dce8f3", borderRadius: 16, padding: 14 }}>
          <div style={{ minHeight: 250, maxHeight: "52vh", overflowY: "auto", display: "grid", alignContent: "start", gap: 12 }}>
            {messages.length === 0 && <p style={{ color: "#8294a7" }}>Model load होने के बाद यहाँ अपना सवाल लिखें।</p>}
            {messages.map((message, index) => <div key={index} style={{ justifySelf: message.role === "user" ? "end" : "start", maxWidth: "90%", background: message.role === "user" ? "#eaf5ff" : "#f4f7fa", padding: 12, borderRadius: 12, whiteSpace: "pre-wrap", lineHeight: 1.6 }}>{message.content}</div>)}
          </div>
          <form onSubmit={sendMessage} style={{ display: "flex", gap: 8, marginTop: 14 }}>
            <input value={input} onChange={event => setInput(event.target.value)} disabled={!ready || busy} placeholder="अपना सवाल लिखें…" style={{ minWidth: 0, flex: 1, padding: 12, border: "1px solid #cbd9e6", borderRadius: 10 }} />
            <button type="submit" disabled={!ready || busy || !input.trim()} style={{ border: 0, borderRadius: 10, padding: "0 16px", background: "#087bc3", color: "#fff", fontWeight: 700 }}>Send</button>
          </form>
        </section>
        {error && <p role="alert" style={{ color: "#b42318", lineHeight: 1.5 }}>{error}</p>}
        <p style={{ fontSize: 12, color: "#718399", lineHeight: 1.5 }}>Privacy: chat prompts and responses are processed by the local model in this browser. The first model download requires internet. Local AI has no live search or cloud tools.</p>
        <p style={{ fontSize: 12, color: "#718399" }}>Powered by Dharm AI · Created by Dharmraj jat</p>
      </div>
    </main>
  );
}
