# DHARM AI Unified Intelligence Platform V1 — Implementation Contract

**Status:** Implementation baseline; capability delivery is staged and evidence-gated  
**Target repository:** `jaatdharm276-alt/dharm-ai`  
**Base:** `main`  
**Product boundary:** DHARM AI is the platform control plane; ORION AI remains a separate product client.  
**Non-goals:** No payment, wallet, subscription, billing, money transfer, or production promotion in this work.

## 1. Implementation rule

V1 is an incremental integration of existing modules, not a rewrite. A capability is not considered implemented merely because it appears in the architecture or capability catalogue. It is enabled only after automated tests, runtime checks, security checks, and observable evidence pass. Existing working routes and product UI must remain backward compatible.

## 2. Existing baseline discovered

The repository already contains:
- Next.js App Router, React, Node.js runtime, PostgreSQL and object-storage dependencies.
- Chat and Agent routes: `app/api/chat/route.js`, `app/api/agent/route.js`, and DHARM-facing wrappers under `app/api/dharm/`.
- A capability registry and read-only capability endpoint: `lib/dharm-capabilities.mjs`, `app/api/dharm/capabilities/route.js`.
- Versioned DHARM API routes for Chat, Agent runs, capabilities, models, file ingestion and tenant-scoped retrieval under `app/api/v1/`.
- Canonical DHARM request context shared by Chat, Agent, account memory and tenant RAG: `lib/dharm-request-context.mjs`.
- Durable Agent run schema/store and authorized status route: migration `007_dharm_agent_runs.sql`, `lib/dharm-agent-run-store.mjs`, and `app/api/dharm/agent/runs/route.js`.
- Bounded, tenant-bound retry lineage: one child retry per parent, maximum three attempts, only from failed/cancelled runs, and client resubmission rather than storing prompts or replaying sensitive input. REST entry point: `POST /api/v1/agents/runs/:runId/retry`.
- Tenant knowledge/RAG modules: `lib/dharm-knowledge-store.mjs`, `lib/dharm-rag-context.mjs`, document extraction and OCR modules.
- Agent planning/coordination, tool guardrails, recovery, evidence and verification modules under `lib/orion-agent-*.mjs`.
- Memory modules under `lib/orion-memory.mjs`, `lib/orion-request-memory.mjs` and PostgreSQL memory store.
- A governed browser-native push-to-talk adapter `lib/dharm-voice-input.mjs`, command classifier/router `lib/dharm-voice-command.mjs`, and DHARM chat integration in `app/dharm/dharm-chat.jsx`.

Current voice evidence includes microphone-gesture gating, cumulative transcript de-duplication, editable transcript routing to Chat/Agent/Workspace, high-impact voice-command blocking, accessible listening/transcribing/error/cancelled states, and explicit device-native speech playback with a user-initiated read/stop control. Server-side speech-to-text and text-to-speech remain unavailable; device voice availability and language depend on the browser and installed voices. Wake-word and continuous listening are not enabled.

## 3. Target service map

| Platform domain | V1 responsibility | Existing code to reuse | Delivery gate |
|---|---|---|---|
| Experience | DHARM web/chat, Chat and Agent modes, workspace; responsive voice controls | `app/dharm/dharm-chat.jsx`, existing app routes | UI + accessibility + mobile tests |
| API & identity | Authenticated user, tenant, product context; schema, quota and request IDs | Existing auth, rate-limit and identity modules | Negative tenant/product access tests |
| Intelligence orchestrator | Intent classification, task plan, capability routing, response policy | Chat/Agent route orchestration and task-mode modules | Deterministic routing tests |
| Reasoning | Structured task decomposition and bounded reasoning execution | Existing Agent flow | Plan/execute/verify integration tests |
| Agent engine | Specialist delegation, bounded steps, cancellation, recovery and final verification | `lib/orion-agent-*.mjs` | Failure injection + evidence tests |
| Memory | Conversation, user and project scopes with authorization and retention | Existing memory modules and PostgreSQL store | RLS, consent, deletion and isolation tests |
| Knowledge/RAG | PDF/image extraction, OCR, chunking, embeddings, hybrid retrieval and citations | DHARM knowledge store, OCR and RAG context | Persistence + retrieval + cross-tenant denial |
| Multimodal | Text, image, audio, video and document ingestion adapters | Existing document/image pathways; voice baseline | Per-modality contract and abuse tests |
| Research/evidence | Source discovery, date/quality checks, deduplication, conflict handling and citations | Existing Agent research/evidence modules | Citation provenance and stale-source tests |
| Tool execution | Registry, validated arguments, per-tool permission, sandbox and audit | Capability registry, tool guardrails, safe fetch | Default-deny + SSRF + timeout tests |
| Security/governance | Tenant/product isolation, privacy, policy, audit, retention and approvals | Existing auth, RLS, prompt guards, safe-fetch | Security acceptance suite |
| Data/infrastructure | PostgreSQL, private object storage, queue/workers, cache, backups | Existing PostgreSQL and Blob integration | Restore, migration and load tests |
| Observability/evaluation | Structured logs, metrics, traces, quality, latency and cost controls | Existing runtime logging and CI | SLO dashboard + redaction tests |

## 4. Voice connection architecture

Voice must be a governed interface to the same chat/agent orchestration path; it must not create a parallel assistant backend.

```text
Microphone permission
  -> Voice Input Adapter (browser/device)
  -> Speech-to-Text adapter
  -> Transcript normalization (Hindi/English, grapheme-safe)
  -> User confirmation / push-to-talk command boundary
  -> Intent + command classifier
  -> Auth + tenant/product policy
  -> Intelligence Orchestrator
  -> Chat or Agent execution
  -> Response text
  -> Text-to-Speech adapter
  -> Audio playback + stop/cancel control
```

Voice requirements:
- Push-to-talk is the V1 default; no always-on microphone or wake-word listener.
- Ask for microphone permission only after an explicit user gesture.
- Show listening, transcribing, thinking, speaking, error and cancelled states.
- Let the user inspect/edit the transcript before execution for consequential commands.
- Never execute purchases, transfers, account changes, deletion or other high-impact actions from voice alone; require the same explicit confirmation as the visual UI.
- Hindi/English language selection must be explicit or safely detected; preserve Devanagari grapheme clusters.
- Do not store raw audio by default. Transcript retention follows the same user/project memory policy as typed messages.
- Speech input and output must use explicit, privacy-reviewed adapters. Current input is browser-native push-to-talk; current output is device-native speech synthesis initiated by the user. No raw audio is stored. Server-side speech services remain unavailable and must be reported accurately.
- Text-to-speech must be interruptible, cancellable, and must not read hidden prompts, secrets, tool arguments, or internal status messages aloud.
- Browser-native speech support is a progressive enhancement, not a guaranteed platform capability.

## 5. Voice command contract

Commands are classified before execution:
1. **Conversation:** ask, explain, summarize — route to Chat.
2. **Research:** search or compare information — route to read-only research with citations.
3. **Workspace:** create or analyze user-authorized files — route to the file/workspace capability.
4. **Agent task:** multi-step work — create a bounded Agent run and expose status.
5. **Sensitive/high-impact:** require explicit visual confirmation and applicable authorization; otherwise refuse.

A command result must include a request/run identifier, final status, and provenance when external tools or sources were used. Unrecognized or low-confidence speech must be clarified rather than guessed.

## 6. API contracts to standardize

Existing routes must remain compatible while versioned contracts are introduced:
- `POST /v1/chat/completions`: authenticated messages, task mode, optional streaming.
- `POST /v1/agents/runs`: bounded agent task creation.
- `GET /v1/agents/runs/:id`: authorized run status and result.
- `GET /v1/capabilities`: server-derived capability status and limitations.
- `POST /v1/voice/transcriptions`: audio-to-transcript adapter contract (only when a secure provider is configured).
- `POST /v1/voice/speech`: text-to-audio adapter contract (only when configured).
- `POST /v1/retrieval/query`: tenant/product-scoped retrieval with source metadata.
- `POST /v1/files`: authorized file ingestion.
- `GET /v1/models`: policy-filtered model capabilities, without exposing credentials.

Streaming contract must define named events for `start`, `status`, `delta`, `citation`, `tool`, `error` and `done`; support cancellation and ensure exactly one terminal event. Do not leak provider-specific internal payloads to clients.

## 7. Delivery sequence

### V1.0 — Baseline contracts and safe orchestration
- Reconcile the architecture documentation with actual code and open PRs.
- Define canonical capability metadata and service boundaries.
- Add request context and API contract tests without breaking existing routes.
- Preserve current feature flags and default-deny execution.

### V1.1 — Voice input and command routing
- Refactor browser recognition behind a DHARM voice input adapter.
- Add transcript normalization and language handling.
- Add command classification and route only supported commands to Chat/Agent.
- Add microphone lifecycle, permission, cancellation and fallback tests.

### V1.2 — Voice output
- Add a server-governed TTS adapter only after provider configuration and privacy policy are established.
- Add audio response delivery, interruption and playback state.
- Verify that hidden/system content and sensitive tool data can never enter spoken output.

### V1.3 — Unified memory and knowledge
- Complete tenant-scoped OCR, extraction, embedding persistence, retrieval and citations.
- Verify user/project memory scopes, retention and deletion.
- Add negative cross-tenant and cross-product tests.

### V1.4 — Agent and tool plane
- Standardize tool registry and permissions.
- Add run lifecycle, event stream, bounded retries and independent verification.
- Keep interactive browser and remote code execution disabled until isolation is proven.

### V1.5 — Production hardening
- Queue/worker boundaries, backups and restore drills.
- Observability, SLOs, cost controls and redacted audit.
- Load, security, failure-injection and mobile voice tests.

## 8. Acceptance criteria

V1 cannot be marked complete until:
- Chat and Agent requests use server-derived authenticated tenant/product context.
- Voice input produces a normalized transcript and does not duplicate cumulative hypotheses.
- Voice commands route to the same policy-controlled Chat/Agent services as typed messages.
- Device-native TTS is available only when the browser exposes speech synthesis and the user explicitly starts playback; server-side TTS remains unavailable.
- User can stop listening and interrupt speech playback.
- High-impact actions require explicit confirmation outside voice-only intent.
- RAG citations point to tenant-authorized source records; cross-tenant retrieval is denied.
- Agent tools are default-deny, arguments are schema-validated, and external egress is allowlisted.
- Streaming emits a terminal event on success, error and cancellation.
- Logs redact secrets and sensitive content.
- Existing test suite, build, CI and preview smoke tests pass.

## 9. Explicitly not enabled by this document

This contract does not itself provision speech services, enable always-on listening, enable interactive browser control, enable unrestricted code execution, create GPU infrastructure, migrate production data, or promote a deployment. These require implementation commits and passing evidence for each gate.

**Decision:** Build DHARM AI V1 by integrating existing capabilities behind one authenticated, policy-controlled orchestration layer. Voice is an input/output interface to that same platform, not a separate assistant.
