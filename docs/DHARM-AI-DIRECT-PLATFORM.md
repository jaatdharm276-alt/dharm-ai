# DHARM AI Direct Platform

## Product boundary

DHARM AI is the independent intelligence platform. ORION AI is a first-party product that consumes the same server-side chat engine. Direct Chat is exposed at `/dharm`; its streaming endpoint is `/api/dharm/chat`.

## Runtime flow

1. A visitor opens `/dharm`.
2. The browser submits a message and bounded conversation history to `POST /api/dharm/chat`.
3. The route delegates to the shared chat handler in `app/api/chat/route.js`.
4. The server chooses the DHARM AI identity from the server-controlled route path, never from a caller-supplied brand field.
5. Existing request validation, message limits, shared Upstash rate limiting, deterministic local answers, Groq provider call, and SSE streaming are reused.
6. ORION AI continues to use `POST /api/chat` and its existing ORION identity.

## Current scope

- Public, anonymous Direct Chat UI at `/dharm`.
- Streaming answers using the existing Groq-backed chat engine.
- Shared rate limits and server-side provider credentials.
- No provider key is exposed to the browser.
- The visitor's current chat is held in browser memory only; durable account history is not part of this first slice.
- Agent route, live search tools, developer API keys, billing, organization workspaces, and separate DHARM user accounts are not yet exposed by this direct-chat page.

## Required deployment configuration

The existing deployment must already have the same server-side configuration required by ORION chat, including `GROQ_API_KEY` and the shared Upstash rate-limit environment. Missing provider configuration returns a safe service error; it does not fall back to a fake response.

## Verification and release

Run `npm test` and `npm run build`. A successful CI run validates the code against the CI environment only. It does not prove that Vercel environment variables, provider quota, live model access, custom domain, or production deployment are configured. Keep this work on a feature branch until reviewed and explicitly released.
