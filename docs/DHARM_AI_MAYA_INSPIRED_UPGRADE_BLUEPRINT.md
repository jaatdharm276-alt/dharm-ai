# DHARM AI — Maya-inspired Agent Upgrade Blueprint

Status: implementation specification derived from the supplied 88-second, 360×640 screen-recording. This is not proof that every pictured capability is production-ready in the source product.

## 1. What the recording visibly demonstrates

| Time (approx.) | Visible behavior | Evidence strength | What it does not prove |
|---|---|---|---|
| 0–16s | Animated galaxy/orbit visual, central glowing core, Hindi narration/subtitles | Directly visible | No proof of an actual reasoning engine behind the animation |
| 18–27s | Large changing counters (293 then 354) over the orbit | Directly visible | Counter meaning, accuracy, and whether values are live are not legible |
| 30–42s | Orbit collapses/changes into a ring/core; Hindi text describes a PC collaboration/connection concept | Partially legible | Actual PC pairing protocol, security, or remote-control capability |
| 39–54s | Desktop software view with many connected nodes and a central numeric node (around 122/123) | Directly visible | Exact node labels and whether this is a workflow graph, task map, or demo visualization |
| 54–78s | Desktop screen with an interactive 3D environment resembling a game/world; side panel and status overlays | Directly visible | No proof of general game control, computer-use reliability, or supported application coverage |
| 81–88s | “A NEW ERA OF MAYA BEGINS” title and return to animated orbit | Directly visible | Marketing statement, not a technical feature |

## 2. Feature inventory: observed vs unverified

### Observed in this recording
- Branded assistant identity and animated visualizer.
- Dynamic numeric indicators.
- A desktop-style node/network view.
- A visible application/3D environment with a side control/status panel.
- Hindi text/subtitles and a Hindi-speaking target audience.
- A short launch/update presentation sequence.

### Not established by this recording
- LLM/model identity, model quality, context length, or benchmark results.
- Real-time web search, source citations, browsing, or factual verification.
- Memory, user accounts, authentication, multi-device sync.
- File upload, parsing, indexing, retrieval, and export.
- Actual PC pairing, remote desktop protocol, keyboard/mouse control.
- Agent planning, tool calling, retries, task verification, or audit logs.
- API integrations, connector registry, permissions, secrets management.
- Voice input/output quality, interruption, wake word, or offline speech.
- Security controls, sandboxing, privacy policy, data retention, encryption.
- Availability, latency, uptime, concurrency, pricing, or operating cost.
- Whether counters are real telemetry or decorative demo values.

## 3. DHARM AI implementation target

Build a stronger, verifiable product rather than copying a cinematic animation and implying capabilities that are not connected.

### Product layers
1. **Identity and command surface** — DHARM AI branding, Hindi/Hinglish/English, accessible chat, voice input, stop/cancel, visible task status.
2. **Reasoning and orchestration** — explicit plan, capability selection, bounded tool calls, retries, evidence collection, final verification.
3. **Research** — web search/fetch, official-source preference, citations, freshness labels, source-quality checks.
4. **Workspace** — private files, upload/list/download/delete, document extraction, search, session/user isolation.
5. **Memory** — user-controlled saved preferences, project context, inspect/edit/delete controls, provenance and retention policy.
6. **Computer/PC bridge** — opt-in paired desktop agent; pairing code, device identity, per-action approvals, scoped permissions, visible activity, emergency revoke. Never expose an unauthenticated remote shell.
7. **Capability registry** — typed tools, schemas, permission scopes, health state, provenance, rate limits, audit events.
8. **Visual command center** — orbit/network visualizer driven by real task/tool events, not fake counters.
9. **Trust and operations** — authentication, authorization, SSRF/egress defense, secret isolation, rate limits, abuse controls, observability and tests.

## 4. Proposed release gates

| Gate | Deliverable | Acceptance criteria |
|---|---|---|
| G0 | Baseline and capability truth table | Every UI capability maps to a real endpoint/tool and test; unsupported items are labelled unavailable |
| G1 | Chat + live Agent status | Chat, cancel, stream, Hindi/Hinglish, status events, error recovery all pass automated tests |
| G2 | Research + evidence | Search/fetch/citations, official URL validation, no fabricated sources; source-level tests |
| G3 | Workspace | File CRUD, size/type limits, cross-user isolation, authorization tests, browser E2E |
| G4 | Memory | Consent, inspect/update/delete, tenant isolation, retention tests |
| G5 | PC bridge | Signed pairing, device revocation, scoped commands, approval gates, sandbox and adversarial tests |
| G6 | Visualizer | Live event-driven nodes/counters with accessible reduced-motion mode; no decorative telemetry presented as real |
| G7 | Production readiness | Security review, load tests, backup/recovery, privacy/terms, billing/cost limits, staged deployment |

## 5. Metrics and calculations DHARM AI must expose

Do not copy the unexplained 293/354/122/123 counters. Replace them with defined telemetry:
- Tasks completed = verified successful tasks / all completed tasks.
- Tool success rate = successful tool calls / attempted tool calls.
- Evidence coverage = factual claims with supporting sources / factual claims requiring sources.
- Median and p95 latency per capability.
- User-visible error rate, cancellation rate, retry rate.
- Workspace storage used / quota; files accepted/rejected.
- Active paired devices and permission grants (never expose secrets).
- Cost per successful task = total model + search + compute cost / verified successful tasks.
Every metric must show its time window, denominator, and source.

## 6. Security boundaries

- No arbitrary shell execution for anonymous users.
- PC control disabled until pairing, authentication, explicit scopes, approval and revocation are implemented.
- All external fetches enforce public-IP validation, redirect revalidation, DNS rebinding defenses and provider-side egress policy.
- Tool credentials remain server-side; never put provider secrets in browser code.
- Files are private by principal, not merely by browser session, for cross-device accounts.
- Audit every privileged action; do not log secrets or file contents by default.

## 7. Current DHARM AI baseline (from existing project audit; revalidate before release)

- Existing DHARM chat and Agent routes, bounded web research, source/citation handling, and two Open-Meteo read-only integrations.
- Existing private workspace backend with session-isolation E2E evidence; the current workspace UI needs a fresh browser/Preview pass.
- GitHub OAuth/session infrastructure exists in the repository, but the DHARM UI still needs a complete account and memory experience.
- Interactive cloud browser/PC control is not production-ready and remains disabled.
- Voice input and Agent progress display have just been added to the DHARM chat UI branch; verify the exact latest branch revision in CI before treating them as released.
- CSP remains report-only pending violation analysis.
- No physical-device test has been performed in this task.

## 8. Immediate engineering sequence

1. Finish CI for the current PR revision, especially responsive chat/workspace browser tests.
2. Re-run a live Preview deployment when Vercel deployment quota permits; do not claim latest UI is live until the deployed SHA matches.
3. Stabilize DHARM chat UX: voice, stop/cancel, Agent progress, scroll behavior, error states.
4. Convert the current capability endpoint into a truthful registry with per-tool schemas, permission scopes and health checks.
5. Add user-bound account-backed workspace/memory; preserve session isolation as a minimum baseline.
6. Design PC bridge as a separate opt-in trusted-device service; keep remote control disabled until security gates pass.
7. Drive the orbit/network visualizer from real task events and defined telemetry.

## 9. Explicit unknowns from the source recording

The video is low-resolution, has no readable product documentation, and this analysis did not establish the semantics of the counters, the node graph labels, or the 3D application's exact automation. Those items must remain unknown until the creator's product documentation or a higher-quality demo is available.
