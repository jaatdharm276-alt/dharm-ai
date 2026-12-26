# Phase 1 — ₹0 Local Inference and Device Validation

## Selected candidate

- Runtime candidate: WebLLM in the browser using WebGPU.
- Initial model candidate: `Qwen2.5-0.5B-Instruct-q4f16_1-MLC`.
- The WebLLM model catalogue estimate is approximately 944.62 MB VRAM. This is not total Android RAM and is not directly comparable to a single GPU storage-buffer limit.
- The 4 GB device-memory threshold is a conservative preflight heuristic, not a model vendor guarantee.
- The browser must expose WebGPU and successfully create an adapter and device.

## Preflight semantics

A preflight result of `eligibleForRuntimeProbe: true` means only that the browser exposed the minimum measured capabilities to attempt loading the runtime. It is not a model-load pass and must never be shown as proof of local AI support.

Unknown device memory and unknown GPU storage-buffer limits are blockers. The preflight does not compare one GPU buffer limit with the model's total VRAM estimate because those values describe different constraints.

## Why the phone test cannot be completed from CI

CI and Vercel run on remote infrastructure. They cannot inspect the user's Android browser GPU adapter, browser feature flags, thermal behavior, available memory, or sustained inference speed. A server build is not a substitute for a real-device inference test.

## Test sequence

1. Open `/dharm/local-ai-check` on the target Android phone over HTTPS.
2. Run the device preflight and inspect the locally displayed JSON report.
3. Integrate and test the WebLLM dependency, model asset delivery, CSP connect/worker policy, cache behavior, and memory handling.
4. Download the quantized model over Wi-Fi and record load time and storage use.
5. Generate fixed Hindi and English prompts. Record first-token latency, tokens/second, total time, and whether the tab reloads or becomes unresponsive.
6. Repeat after closing and reopening the app to verify model cache behavior.
7. Run a sustained multi-prompt test and verify cleanup/recovery after abort or GPU device loss.
8. Only after repeated successful generation may the phone be marked supported.

## Safety and cost

- Do not enable hosted, usage-billed inference as a fallback for the ₹0 path.
- No API key or private data is sent by the device preflight.
- Model assets are downloaded from the model host on first use; browser cache behavior must be verified on target Android browsers.
- Text generation success does not establish safe tool calling. Agent actions must continue to use server-side authorization and strict tool-argument validation.

## Current implementation boundary

This branch hardens the device preflight and its unit tests. It still does not integrate the WebLLM runtime into production chat. The runtime, dependency/lockfile, CSP, worker bundling, model loading, chat routing, and real-device generation remain separate acceptance gates.
