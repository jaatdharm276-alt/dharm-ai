"use client";

import { useState } from "react";
import { classifyDeviceCapabilities, LOCAL_MODEL_PROFILE } from "../../../lib/orion-device-capability.mjs";

export default function LocalAiDeviceCheckPage() {
  const [status, setStatus] = useState("Not tested");
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(false);

  async function runCheck() {
    setBusy(true);
    setStatus("Checking device…");
    setReport(null);
    let adapter = null;
    let device = null;
    try {
      const webGpuAvailable = typeof navigator !== "undefined" && !!navigator.gpu;
      if (webGpuAvailable) {
        adapter = await navigator.gpu.requestAdapter({ powerPreference: "high-performance" });
      }
      device = adapter ? await adapter.requestDevice() : null;
      const maxBufferBytes = adapter?.limits?.maxStorageBufferBindingSize ?? null;
      const result = classifyDeviceCapabilities({
        secureContext: globalThis.isSecureContext === true,
        webGpuAvailable,
        adapterAvailable: !!adapter,
        deviceAvailable: !!device,
        deviceMemoryGb: navigator.deviceMemory ?? null,
        maxBufferBytes,
      });
      setReport({
        ...result,
        browser: navigator.userAgent,
        platform: navigator.platform || "Not reported",
        hardwareConcurrency: navigator.hardwareConcurrency || null,
        language: navigator.language || null,
        gpu: adapter?.info ? {
          vendor: adapter.info.vendor || "Not reported",
          architecture: adapter.info.architecture || "Not reported",
          device: adapter.info.device || "Not reported",
          description: adapter.info.description || "Not reported",
        } : null,
      });
      setStatus(result.eligibleForRuntimeProbe
        ? "Preflight checks passed — real model load test required"
        : "Preflight blocked — see measured blockers below");
    } catch (error) {
      setStatus("Device check failed");
      setReport({ error: String(error?.message || error) });
    } finally {
      device?.destroy?.();
      setBusy(false);
    }
  }

  return (
    <main style={{ maxWidth: 760, margin: "0 auto", padding: 24, color: "#172033" }}>
      <h1>DHARM AI — Local AI Device Check</h1>
      <p>This page checks browser-exposed WebGPU capabilities only. It does not download a model, run inference, or send device data to a server.</p>
      <section style={{ border: "1px solid #d8deea", borderRadius: 14, padding: 16, marginTop: 18 }}>
        <h2>Target model profile</h2>
        <p><strong>{LOCAL_MODEL_PROFILE.id}</strong></p>
        <p>Catalogue estimate: {LOCAL_MODEL_PROFILE.estimatedVramMb} MB VRAM; context window: {LOCAL_MODEL_PROFILE.contextWindow} tokens.</p>
        <p>The reported VRAM estimate is not total Android RAM and is not directly comparable to one GPU buffer limit.</p>
      </section>
      <button onClick={runCheck} disabled={busy} style={{ marginTop: 18, padding: "12px 18px", borderRadius: 10, border: 0, background: "#18243a", color: "white", fontWeight: 600 }}>
        {busy ? "Checking…" : "Run phone compatibility check"}
      </button>
      <h2 style={{ marginTop: 22 }}>Result: {status}</h2>
      {report && <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", background: "#f3f5f8", padding: 14, borderRadius: 10, fontSize: 12 }}>{JSON.stringify(report, null, 2)}</pre>}
      <p style={{ marginTop: 18, color: "#596579" }}>A preflight pass only permits the next runtime probe. Final PASS requires loading the actual model, generating fixed Hindi and English prompts, measuring latency and stability, and repeating the test after app restart.</p>
    </main>
  );
}
