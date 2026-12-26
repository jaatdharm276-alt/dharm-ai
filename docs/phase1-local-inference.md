# Phase 1 — ₹0 Local Inference and Device Validation

## Selected candidate

- Runtime candidate: WebLLM in the browser using WebGPU.
- Initial model candidate: `Qwen2.5-0.5B-Instruct-q4f16_1-MLC`.
- The current WebLLM model catalogue lists this low-resource model at approximately 944.62 MB VRAM. This is not the same as total RAM usage and does not prove Android compatibility.
- The runtime requires a WebGPU-capable browser. Browser/device support must be tested on the actual target phone.

## Why the phone test cannot be completed from CI

CI and Vercel run on remote Linux infrastructure. They cannot inspect the user's Android browser GPU adapter, browser feature flags, thermal behavior, available memory, or sustained inference speed. A server build is not a substitute for a real-device inference test.

## Test sequence

1. Open `/dharm/local-ai-check` on the target Android phone over HTTPS.
2. Run the device preflight. Save the JSON report; it contains browser/GPU metadata and is displayed locally.
3. A preflight eligible result is not a model PASS. The runtime dependency, model asset delivery, CSP connect/worker policy, model cache, and memory behavior must be integrated and tested before enabling local inference in the main chat.
4. Download the quantized model over Wi-Fi and record load time and storage usage.
5. Generate a fixed Hindi prompt and a fixed English prompt. Record first-token latency, tokens/second, total time, and whether the tab reloads or becomes unresponsive.
6. Repeat after closing and reopening the app to verify model cache behavior.
7. Only after successful repeated generation may the phone be marked supported.

## Safety and cost

- Do not enable the hosted, usage-billed inference adapter as a fallback for the ₹0 path.
- No API key or private data is sent by the device preflight.
- Local model assets are downloaded from the model host on first use; subsequent runs may use browser cache.
- Tool calling is not trusted merely because text generation works. Agent actions must continue to use the server's existing authorization and strict tool-argument validation.

## Current implementation boundary

The device preflight and unit tests are separate from the production chat runtime. This branch intentionally does not claim local model inference is integrated until package/lockfile, CSP, worker bundling, model loading, chat routing, and real-device generation are all verified.
