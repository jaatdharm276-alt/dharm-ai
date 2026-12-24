# DHARM AI browser-local inference runtime

## Current implementation

- Route: `/dharm/local-ai`
- Runtime: WebLLM `0.2.89`, loaded lazily from the pinned `https://esm.run` URL after explicit user action.
- Model: `Qwen2.5-1.5B-Instruct-q4f16_1-MLC`, catalogue estimate ~1.6 GB GPU memory; additional runtime memory is required. Keep this model ID stable; do not switch models during troubleshooting.
- Compute: WebLLM `CreateMLCEngine` on the page thread. The external module worker was removed after Android reported `module load/worker execution failed`. This avoids that worker-loading path but can make the UI less responsive during model load or generation.
- Generation: non-streaming browser-local chat completions; no DHARM chat API, Groq API, server inference, agent tools, or paid fallback. Hindi-focused system instructions and decoding controls are applied (`temperature: 0.65`, `top_p: 0.9`, `repetition_penalty: 1.08`, `max_tokens: 192`). These controls are mitigation, not a guarantee of fluent Hindi.
- Cache: WebLLM IndexedDB backend. The app never clears this cache. Successfully stored model shards should be reused after reload; only missing or failed shard requests should need network access. Browser storage eviction remains possible.
- CSP: includes the pinned runtime CDN and the Hugging Face/Xet regional model-download hosts currently identified by the project.
- Failure handling: runtime import timeout 60 seconds, model progress stall timeout 5 minutes after progress begins, and total model initialization timeout 20 minutes. Transient fetch failures are retried up to four times with backoff. No cache is cleared. A stalled initialization may leave an underlying browser request active until the page is closed.

## User-facing test

1. Open the Preview URL plus `/dharm/local-ai` in Chrome on Android over HTTPS.
2. Tap **Load local model** once and keep the page open on Wi-Fi.
3. Observe the live progress text. If the runtime CDN does not respond within 60 seconds, no model progress arrives for 5 minutes after progress has begun, or total initialization exceeds 20 minutes, the page must show a diagnostic error.
4. If the model reports ready, generate at least one Hindi and one English response.
5. Record first-token latency and total generation time.
6. Close the tab, reopen it, and verify model reuse from IndexedDB; previously downloaded shards must not be fetched again.
7. After a successful first load, enable airplane mode and try another prompt.
8. Run at least five prompts in sequence; check for tab reload, overheating, slowdown, or browser crash.
9. Test Stop and Unload. Stop applies to generation; it does not cancel model initialization.

## Important limitations

- This is an isolated local-inference test surface, not yet a replacement for the main DHARM AI chat route.
- The route has no hosted inference fallback. Prompts and generated text are sent to the local WebLLM runtime in the browser; public runtime/model assets are downloaded during initialization.
- The model is small and is not equivalent to a hosted large model for reasoning, coding, or tool use. Sampling and prompt tuning can reduce repetitive output but cannot guarantee correct or fluent Hindi for every request.
- CI, Vercel build, and HTTP 200 do not prove Android WebGPU compatibility or successful model download.
- Browser cache may be evicted; offline behavior is not guaranteed until physically verified.
- The runtime is loaded from a pinned external ESM CDN rather than an npm dependency, retaining a runtime CDN supply-chain dependency.
- A device is not declared supported until real generation, restart/cache, offline, and sustained-use tests pass.
