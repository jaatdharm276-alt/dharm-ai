# DHARM AI browser-local inference runtime

## Current implementation

- Route: `/dharm/local-ai`
- Runtime: WebLLM `0.2.89`, loaded lazily from the pinned `https://esm.run` URL after the user explicitly selects **Load local model**.
- Model: `Qwen2.5-0.5B-Instruct-q4f16_1-MLC`, a WebLLM prebuilt model record (catalogue estimate ~945 MB GPU memory, 4K context).
- Compute: dedicated module worker at `/local-ai-webllm-worker.js`.
- Generation: streamed browser-worker chat completions; no DHARM chat API, Groq API, server inference, agent tools, or automatic paid fallback.
- Cache: WebLLM default Cache API backend. Browser cache persistence and offline model availability must be tested on the target Android browser.
- CSP: allows the pinned runtime host and the model/runtime asset hosts required by WebLLM; WebAssembly compilation is enabled with `wasm-unsafe-eval`.

## User-facing test

1. Open the Preview URL plus `/dharm/local-ai` in Chrome on Android over HTTPS.
2. Tap **Load local model** and keep the tab open on Wi-Fi until the model reports ready.
3. Generate at least one Hindi and one English response.
4. Record first-token latency and total generation time.
5. Close the tab, reopen it, and verify the model can be reused from browser cache.
6. After a successful first load, enable airplane mode and try another prompt.
7. Run at least five prompts in sequence; check for tab reload, device overheating, severe slowdown, or browser crash.
8. Test Stop and Unload.

## Important limitations

- This is an isolated local-inference test surface, not yet a replacement for the main DHARM AI chat route.
- The route deliberately does not fall back to hosted inference. Prompts entered here remain in the page/worker; only public runtime/model assets are downloaded.
- The model is small and is not equivalent to the hosted large model for reasoning, coding, or tool use.
- A successful Vercel build or remote browser fetch does not prove Android WebGPU compatibility.
- The browser may evict cached model files. Offline behavior is not guaranteed until physically verified.
- The WebLLM runtime is loaded from a pinned external ESM CDN URL rather than installed as an npm dependency, avoiding an unverified lockfile edit. This creates a runtime supply-chain dependency on that pinned CDN package.
- The target phone must pass real generation, restart/cache, offline, and sustained-use checks before being declared supported.
