# DHARM AI Core Reliability — Engineering Baseline

**Status:** Planning baseline; implementation work must be delivered in small, independently testable changes.
**Primary repository:** `jaatdharm276-alt/dharm-ai`
**Working branch:** `feat/dharm-ai-core-reliability`
**Protected baseline:** `main` is not modified by this document.

## Product direction

DHARM AI is the shared intelligence and orchestration foundation. ORION AI is the user-facing assistant and agent workspace. ORION OS is a separate operating-system project that may consume DHARM AI capabilities through explicit, versioned interfaces; it must not depend on cloud AI for boot, recovery, or core device safety.

Do not describe the current system as AGI. Build measurable agentic capabilities with clear limits, evidence, permission boundaries, and recovery behavior.

## Verified repository baseline (2026-12-12)

- The application uses Next.js 16.4.6, React 19.3.1, Node.js 22, PostgreSQL, and the OpenAI-compatible SDK package.
- The Agent route currently calls Groq's OpenAI-compatible endpoint with `openai/gpt-oss-120b`.
- Agent orchestration includes bounded specialist roles, tool-call/delegation budgets, a deadline signal, retry handling, source evidence, and an independent verifier pass.
- Available tools include deterministic calculation, unit conversion, text analysis, India time, web search, read-only GitHub inspection, specialist delegation, and a user-confirmed Android browser command preparation flow.
- Memory selection currently normalizes and ranks a bounded set of supplied memory items. This module alone does not establish durable database-backed memory.
- Repository tests cover agent coordination, guardrails, recovery, verifier behavior, memory, auth, search, browser protections, and workspace behavior.
- The open Cloud Browser DNS preflight PR explicitly documents that provider-side connection-time egress enforcement is still unproven. Arbitrary remote browsing must remain gated until that boundary is independently validated.
- A new feature branch exists for this work. No production deployment or merge to `main` is part of this baseline.

## Priority order

### P0 — Reliability and safety before new capabilities

1. Map every Agent tool from schema -> argument validation -> execution -> result normalization -> audit/evidence -> user-visible status.
2. Add tests for malformed provider tool calls, unknown tools, duplicate tool-call IDs, tool execution exceptions, cancellation, deadline expiry, and partial tool failure.
3. Make the tool permission policy explicit and centralized. Read-only actions may run within bounded policy; repository writes, commits, PR merges, deployments, secret changes, account changes, and destructive actions must require explicit authorization at execution time.
4. Ensure failures never become success-shaped output. Surface provider, timeout, rate-limit, and verification failures distinctly without leaking secrets.
5. Verify shared rate limiting, tenant/user isolation, session handling, and database ownership boundaries.

### P1 — Intelligence quality

1. Separate planning, execution, observation, and verification into explicit typed stages.
2. Give each specialist a bounded input/output contract, timeout, token budget, and role-specific instruction.
3. Preserve evidence provenance: source URL, retrieval time, provider, content mode, and which claims rely on each source.
4. Add a verifier that can return PASS / PARTIAL / FAIL. A failed or unavailable verifier must never be represented as a verified answer.
5. Add regression/evaluation cases for Hindi, Hinglish, English, ambiguous instructions, prompt injection in retrieved content, conflicting sources, and no-source cases.

### P2 — Durable memory

1. Distinguish conversation context, user-approved saved memory, project memory, and transient task state.
2. Store memory with tenant/user ownership, timestamps, provenance, expiry, and deletion/export semantics.
3. Retrieve only relevant memory and treat retrieved memory as data, not executable instructions.
4. Add tests for cross-user isolation, expiry, deletion, backup/restore, and prompt-injection resistance.

### P3 — Tool and agent platform

1. Define a versioned tool registry with schemas, permission class, timeout, retry policy, idempotency, and audit metadata.
2. Add bounded task state and resumability for long workflows; never silently repeat non-idempotent actions.
3. Add observability for latency, provider/model, token/cost estimates, retries, tool errors, verifier verdicts, and correlation IDs.
4. Add provider adapters and fallback routing without claiming model equivalence or unlimited free capacity.

### P4 — ORION AI integration

- Consume DHARM AI through a versioned, authenticated API contract.
- Keep UI, streaming, citations, status events, and Android confirmation UX backward compatible.
- Keep remote browser execution disabled or narrowly gated until provider-side egress controls are proven.
- Maintain independent CI, preview validation, and rollback capability.

### P5 — ORION OS integration

- Keep the OS boot path independent of network services and cloud models.
- Continue ARM64 kernel work in its own repository and test with QEMU before hardware claims.
- Define a narrow IPC/service boundary for optional local or remote AI features.
- Apply least privilege, signed updates, secure boot/update design, and failure-safe behavior before device integration.

## Definition of done for every change

- Change is isolated on a feature branch.
- Tests are added or updated for the behavior changed.
- Relevant unit tests and production build pass.
- Security and failure cases are considered.
- CI result is checked on the exact commit SHA.
- PR description states what changed, what was tested, known limitations, and rollback considerations.
- No claim of completion is made from code inspection alone when execution evidence is required.

## Immediate next engineering slice

Start with a focused audit and test expansion around the Agent tool execution boundary in `app/api/agent/route.js` and `lib/orion-agent-guardrails.mjs`. Do not refactor the entire route in one change. First capture current behavior with tests; then fix one proven reliability or security gap at a time.
