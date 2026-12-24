# DHARM AI browser-local inference runtime

## Current implementation

- Route: `/dharm/local-ai`
- Runtime: WebLLM `0.2.89`, loaded lazily from the pinned `https://esm.run` URL after explicit user action.
- Model: `Qwen2.5-0.5B-Instruct-q4f16_1-MLC`, catalogue estimate ~945 MB GPU memory; additional runtime memory is required.
- Compute: dedicated module worker at `/local-ai-webllm-worker.js`.
- Generation: streamed browser-worker chat completions; no DHARM chat API, Groq API, server inference, agent tools, or paid fallback.
- Cache: WebLLM default Cache API backend; browser cache persistence and offline availability must be physically tested.
- CSP: includes Hugging Face's documented US/EU Xet and CDN model-download hosts plus the pinned runtime CDN.
- Failure handling: runtime import timeout 60 seconds, model progress stall timeout 90 seconds after progress begins, total model initialization timeout 8 minutes, model-load rejection and explicit runtime/progress/total timeouts. A stalled load now terminates the worker and surfaces a diagnostic instead of spinning forever.

## User-facing test

1. Open the Preview URL plus `/dharm/local-ai` in Chrome on Android over HTTPS.
2. Tap **Load local model** once and keep the page open on Wi-Fi.
3. Observe the live progress text. If the runtime CDN does not respond within 60 seconds, no model progress arrives for 90 seconds, or total load exceeds 8 minutes, the page must show a specific error and stop the worker.
4. If the model reports ready, generate at least one Hindi and one English response.
5. Record first-token latency and total generation time.
6. Close the tab, reopen it, and verify model reuse from browser cache.
7. After a successful first load, enable airplane mode and try another prompt.
8. Run at least five prompts in sequence; check for tab reload, overheating, slowdown, or browser crash.
9. Test Stop and Unload. If a timeout appears, reload the page once to release any in-flight initialization before retrying.

## Important limitations

- This is an isolated local-inference test surface, not yet a replacement for the main DHARM AI chat route.
- The route has no hosted inference fallback. Prompts and generated text stay in the browser worker; public runtime/model assets are downloaded during initialization.
- The model is small and is not equivalent to a hosted large model for reasoning, coding, or tool use.
- CI, Vercel build, and HTTP 200 do not prove Android WebGPU compatibility or successful model download.
- Browser cache may be evicted; offline behavior is not guaranteed until physically verified.
- The runtime is loaded from a pinned external ESM CDN rather than an npm dependency, avoiding an unverified lockfile edit but retaining a runtime CDN supply-chain dependency.
- A device is not declared supported until real generation, restart/cache, offline, and sustained-use tests pass.
