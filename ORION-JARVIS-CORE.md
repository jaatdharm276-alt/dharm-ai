# ORION JARVIS CORE

ORION JARVIS CORE is the bounded agentic execution layer for ORION AI. It is inspired by modern tool-using agent architectures; it is not Claude's proprietary internal brain and it is not a claim of artificial general intelligence.

## Current architecture

- **Main brain:** Groq's OpenAI-compatible chat-completions API using `openai/gpt-oss-120b`.
- **Agent router:** Agent mode in the existing chat UI routes to `/api/agent`; normal Chat, Study, Work and Content modes continue using `/api/chat`.
- **Agentic brain cycle:** A dedicated planner specialist creates an explicit task plan before execution. The main brain can adapt that plan as tool evidence arrives, then an independent verifier checks the proposed answer before final delivery.
- **Tool loop:** The server can request tools, execute them, return tool results to the model, and repeat within a bounded budget.
- **Specialist agents:** Planner, research analyst, coder, security reviewer and verifier. These are role-specialized model calls, not separate independently hosted models.
- **Built-in tools:** India date/time, restricted arithmetic parser, read-only public web search through Tavily keyless mode (free, no account or API key; provider rate limits apply), optional account-based Tavily quota, and specialist delegation. Search is enabled by default and can be disabled with `ORION_ENABLE_EXTERNAL_SEARCH=false`. Each task is limited to one basic search and at most three results.
- **Memory v3 foundation:** Local memory remains available offline. Users may explicitly opt into account sync; PostgreSQL memory is scoped to the verified OAuth user and active tenant, and server-side Chat/Agent retrieval uses it only after consent. Turning sync off revokes consent and deletes the cloud copy. Up to 12 notes / 300 characters each; export/import remains supported. Cloud sync requires the 003 migration, live PostgreSQL, and OAuth configuration.
- **Safety:** Request-size limits, server-side API keys, bounded tool/search/delegation counts, untrusted search-result handling, no arbitrary shell/code execution, and no side-effecting device/account tools.

## Environment setup

Copy `.env.example` to your local `.env.local` and configure:

| Variable | Required | Purpose |
| --- | --- | --- |
| `GROQ_API_KEY` | Yes | Chat and agent model requests |
| `ORION_ENABLE_EXTERNAL_SEARCH` | No | Set to `false` to disable free keyless search; otherwise enabled |
| `TAVILY_API_KEY` | No | Optional account-based Tavily quota; keyless search works without it |

Never commit `.env.local` or real API keys. The repository ignores local environment files and keeps only the safe `.env.example` template.

## Agent mode flow

1. Receive the user task and recent conversation context.
2. The planner specialist creates an ordered plan, dependencies, risks, and completion checks.
3. The main brain follows or adapts the plan and decides which bounded tools or specialists are useful.
4. Execute only the declared tools and feed their outputs back into the main brain.
5. The verifier specialist independently checks the proposed answer for gaps, unsupported claims, and safety issues.
6. The main brain incorporates verification findings and delivers the final, limitation-aware answer.

## Not yet integrated

The account-memory implementation is **consent-gated and fail-closed**. Until the database migration and OAuth runtime are configured, memory remains local. Account sync is not automatic; the user must turn it on in the Memory panel. The current implementation does not automatically extract memories and does not claim semantic/vector retrieval. Android system-level control, camera/hand-gesture/sensor input, smart-home control, file-system writes, account actions, and unattended background automation are not yet integrated. Those require dedicated storage, Android companion/native permissions, provider integrations, and explicit approval/audit flows. The current web app must not claim these actions are available.

## Validation

GitHub Actions runs the Next.js production build on pushes to `main` and `orion-ai/**` branches. Check the Actions run for the exact commit before treating a change as build-verified.
