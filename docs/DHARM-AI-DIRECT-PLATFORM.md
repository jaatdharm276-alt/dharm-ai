# DHARM AI Direct Platform

## Product boundary

DHARM AI is the independent intelligence platform. ORION AI is a first-party product that consumes the same server-side chat engine. Direct Chat is exposed at `/dharm`; its streaming endpoint is `/api/dharm/chat`.

## Runtime flow

1. A visitor opens `/dharm`.
2. The browser submits a message and bounded conversation history to `POST /api/dharm/chat`.
3. The route delegates to the shared chat handler in `app/api/chat/route.js`.
4. The server chooses the DHARM AI identity from the server-controlled route path, never from a caller-supplied brand field.
5. Existing request validation, message limits, shared Upstash rate limiting, deterministic local answers, configured server-side chat service, and SSE streaming are reused.
6. ORION AI continues to use `POST /api/chat` and its existing ORION identity.

## Current scope

- Public, anonymous Direct Chat UI at `/dharm`.
- Streaming Normal Chat using the existing configured chat engine.
- Agent mode reuses the bounded server-side Agent engine with a DHARM-specific identity, a separate rate-limit bucket, and no ORION Android browser command. The underlying search and reasoning helpers are shared; ORION's own route and prompt remain unchanged.
- Read-only external API access is available through the built-in Open-Meteo connector. Additional connectors require server-side HTTPS base URLs and explicit path allowlists in `DHARM_API_CONNECTORS_JSON`.
- Optional Python/JavaScript execution runs in the third-party isolated remote sandbox and is disabled by default. The server owner must set `DHARM_ENABLE_CODE_EXECUTION=true` after accepting the third-party code privacy implications. Never submit secrets or sensitive source code.
- Interactive cloud-browser control remains disabled until provider-side egress isolation is verified.
- Shared rate limits and server-side provider credentials; no provider key is exposed to the browser.
- The visitor's current chat is held in browser memory only; durable account history is not part of this first slice.
- Developer API keys, billing, organization workspaces, and separate DHARM user accounts are not part of this first slice.

## Required deployment configuration

The existing deployment must already have the server-side configuration required by ORION chat, including `GROQ_API_KEY` and the shared Upstash rate-limit environment. The Agent can optionally fail over to Gemini through its OpenAI-compatible API when `GEMINI_API_KEY` is set and `GEMINI_AGENT_FREE_TIER=true`. Keep that flag `false` unless the Gemini project is confirmed to have billing disabled and Free Tier access; this prevents accidental paid-tier requests. `GEMINI_AGENT_MODEL` defaults to `gemini-3.5-flash-lite`. Missing or exhausted providers return a safe partial/service error; they do not fall back to a fake response.

## Verification and release

Run `npm test` and `npm run build`. A successful CI run validates the code against the CI environment only. It does not prove that Vercel environment variables, provider quota, live model access, custom domain, or production deployment are configured. Keep this work on a feature branch until reviewed and explicitly released.


## Optional server configuration

- `DHARM_ENABLE_CODE_EXECUTION=false` by default. Set to `true` only if you accept that code snippets are sent to isolated remote sandbox; the application server never executes the submitted code.
- Built-in `open-meteo` and `open-meteo-geocoding` are read-only GET connectors for `/v1/forecast` and `/v1/search`. Use geocoding first to resolve a place name, then pass validated latitude/longitude to the forecast connector.
- Custom connectors use `DHARM_API_CONNECTORS_JSON`, a JSON array of objects with `name`, public HTTPS `baseUrl`, `auth` (`none` or `bearer`), optional `tokenEnv`, and `allowedPaths`, plus optional `allowedQueryKeys`. Requests are GET-only, paths are allowlisted, DNS answers are validated and pinned, redirects are disabled, and response bodies are capped.
- Bearer credentials are read only from server environment variables named by `tokenEnv`; they are sent only to the configured origin with redirects disabled.
