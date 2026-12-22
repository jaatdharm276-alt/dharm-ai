# DHARM AI Core — Unified Platform Architecture

**Status:** Target architecture and implementation contract  
**Primary platform:** DHARM AI Core  
**First product:** ORION AI  
**Architecture principle:** One platform, shared infrastructure, isolated products.

## 1. Executive decision

DHARM AI is the sole platform-level control plane and source of truth for shared AI capabilities, model access, compute orchestration, storage services, identity policy, observability, and platform governance. ORION AI is a separately branded product built on those capabilities through versioned DHARM AI APIs.

“Single route” means one governed platform and one set of shared service contracts. It does **not** mean one physical server, one database schema, one bucket, or unrestricted shared access. Components may be deployed across multiple providers and failure domains while remaining governed by DHARM AI.

## 2. Logical architecture

```text
Clients
  |-- DHARM AI web / mobile
  |-- ORION AI web / mobile
  |-- Future first-party products
          |
          v
DHARM AI API Edge
  - TLS, request IDs, schema validation, quotas
  - authentication and product-scoped authorization
          |
          v
DHARM AI Control Plane
  - product registry and tenant policy
  - model gateway and routing policy
  - tool/agent registry and permissions
  - usage metering, budgets and billing
  - secrets references (never expose provider secrets to clients)
          |
          +-------------------+---------------------+
          |                   |                     |
          v                   v                     v
  Intelligence Plane     Data Plane           Operations Plane
  - model adapters       - PostgreSQL         - logs / metrics
  - prompt/versioning    - object storage     - traces / audit
  - retrieval/RAG        - vector index       - alerts / SLOs
  - agent orchestration  - backups            - cost controls
          |
          v
  Compute Plane
  - CPU services / workers
  - GPU inference pools (when justified)
  - isolated job execution
  - provider-side egress gateway
```

## 3. Platform boundaries

### DHARM AI Core owns
- Stable, versioned APIs for chat, models, files, retrieval, agents and usage.
- Identity, product registry, tenant and role policy.
- Model/provider adapters, routing, fallback and model capability metadata.
- Storage abstractions, encryption policy, retention, backup and restore.
- Compute scheduling, workload isolation and egress policy.
- Audit logs, telemetry, budgets, quotas and incident response.

### ORION AI owns
- ORION-branded UI, UX, product workflows and feature configuration.
- ORION-specific user-facing settings and product experience.
- Product-scoped calls to DHARM AI APIs.
- Product-specific presentation of citations, tools and agent activity.

ORION must not independently provision a parallel model gateway, shared knowledge store, cloud compute platform, or provider credential collection. Exceptions require an explicit architecture decision.

## 4. Data and storage architecture

Use one governed data platform with logically isolated data domains:

| Domain | Recommended storage | Access boundary |
|---|---|---|
| Platform registry, tenants, policy, usage | PostgreSQL | Core services only |
| Product/user metadata | PostgreSQL schemas or tenant-keyed tables | Enforced tenant and product authorization |
| Conversations and message metadata | PostgreSQL | Product + tenant + user scope |
| Uploads, generated files, large objects | Object storage | Private buckets/containers; signed, short-lived access |
| Embeddings and retrieval metadata | PostgreSQL vector extension or dedicated vector store | Same tenant/product filters as source records |
| Audit and security events | Append-only log store / restricted tables | Security and operations roles |
| Backups | Separate account/project or failure domain | Restore operators only |

Every tenant-owned record must carry a stable tenant identifier and product identifier where applicable. Authorization must be enforced server-side on every read, write, search, export and delete. Never rely on UI filtering. Cross-product sharing is opt-in, explicit, auditable and narrowly scoped.

Data lifecycle requirements:
- Define classification, retention and deletion policy before production rollout.
- Encrypt in transit and at rest; keep encryption keys and provider secrets server-side.
- Use private-by-default object storage and short-lived signed URLs.
- Back up database and object data; regularly test restoration.
- Do not send private user content to external model providers unless the configured provider policy permits it and the user/product terms cover it.
- Keep provider request/response logging redacted and retention-limited.

## 5. Model gateway

All product model calls go through a DHARM AI Model Gateway.

Responsibilities:
1. Authenticate the calling product and user context.
2. Check capability, data classification, budget and rate limits.
3. Select a provider/model based on task, availability, latency, quality and cost.
4. Apply provider-specific request/response adapters.
5. Enforce timeout, cancellation, token/output limits and retry policy.
6. Return a normalized response with model/provider provenance and usage metadata.
7. Record a redacted audit/usage event.

Routing policy must support explicit allowlists, per-product model permissions, circuit breakers, bounded retries and deterministic fallback. Never silently fall back to a provider that violates data residency, privacy, budget or capability policy. Provider keys must never reach browser clients.

## 6. Compute and cloud topology

Start with managed services and scale only from measured demand:
- Web/API runtime: existing Next.js/Vercel deployment while it meets reliability and cost needs.
- Relational data: managed PostgreSQL/Neon with production isolation, connection pooling and tested backups.
- Object storage: private managed object storage with lifecycle rules.
- Background tasks: queue + stateless workers.
- GPU: on-demand or reserved GPU provider only after inference workload, throughput and cost benchmarks justify it.
- Egress: controlled server-side gateway with default-deny destinations, provider-side network restrictions, DNS/IP validation, redirect revalidation and live tests.

Do not purchase or reserve an 8 TB or GPU server solely as a target number. Size storage and compute from workload measurements, growth forecasts, redundancy and recovery objectives. A hybrid topology is acceptable, but DHARM AI remains the single governance and service entry point.

## 7. Security model

- Product identity is distinct from user identity.
- Every API request has authenticated user, tenant and product context.
- Enforce least privilege and deny by default.
- Separate production, preview and development credentials and data.
- Require server-side authorization for every object and operation.
- Apply CSRF/origin protections to browser mutations.
- Apply quotas and rate limits at API and expensive-tool boundaries.
- Treat external URLs, uploaded files, model output and tool arguments as untrusted.
- Browser/network tools remain disabled unless provider-side egress isolation is independently verified.
- Code execution runs in a disposable, isolated sandbox with no default network or secrets.
- Log security decisions without logging secrets or unnecessary personal content.
- Require CI, dependency/security checks, migration checks and smoke tests before release.

## 8. API contract

Use versioned, product-aware APIs, for example:
- `POST /v1/chat/completions`
- `POST /v1/agents/runs`
- `POST /v1/files`
- `POST /v1/retrieval/query`
- `GET /v1/models`
- `GET /v1/usage`

Each request carries authenticated context derived by the server, not trusted client-supplied tenant claims. Responses should include request ID, capability/model provenance and usage where appropriate. Streaming must use a documented SSE event contract with cancellation and terminal error events.

## 9. Reliability and operations

Define and monitor:
- API availability and p95 latency.
- Model success, provider error and fallback rates.
- Queue depth and job age.
- Database connection saturation and query latency.
- Storage growth and backup age.
- Per-product token, compute and storage cost.
- Security denials and suspicious egress attempts.

Use health/readiness endpoints, structured logs, distributed traces, alerting, deployment rollback and tested restore procedures. Set explicit RPO/RTO targets before claiming disaster recovery.

## 10. Migration roadmap

### Phase 0 — Baseline and guardrails
- Inventory current DHARM/ORION routes, providers, secrets, databases, storage and workers.
- Map every data owner and product boundary.
- Establish CI gates, environment separation and migration rollback procedures.
- Keep risky capabilities disabled until controls are proven.

### Phase 1 — Core contracts
- Define product/tenant identity middleware.
- Define versioned DHARM API contracts.
- Add model gateway adapter interface and usage schema.
- Add central storage abstraction and authorization tests.

### Phase 2 — Data consolidation
- Move product access behind DHARM APIs.
- Migrate data with checksums, row counts and rollback plan.
- Add per-product namespaces, retention and backup/restore tests.
- Remove duplicate credentials and direct provider calls from product clients.

### Phase 3 — ORION integration
- Route ORION chat, agent, file and retrieval features through DHARM APIs.
- Preserve ORION UI and product-specific behavior.
- Verify tenant/product isolation with negative cross-access tests.

### Phase 4 — Compute and egress
- Introduce queues and workers where justified.
- Establish provider-side egress controls and live network tests.
- Benchmark GPU inference before committing capacity.

### Phase 5 — Production hardening
- Load, failover, restore and security testing.
- Cost and quota enforcement.
- Gradual rollout, telemetry review and rollback readiness.

## 11. Definition of done

The architecture is implemented only when:
- ORION uses DHARM-owned versioned APIs for shared capabilities.
- No duplicate unmanaged model/storage/compute route remains for ORION.
- Product and tenant isolation is demonstrated by automated negative tests.
- Secrets are server-side and provider calls are policy-controlled.
- Data backups can be restored and verified.
- Provider-side egress controls pass live tests.
- CI and production smoke tests pass.
- Deployment and runtime telemetry identify the exact release.
- No security capability is marked enabled without evidence.

## 12. Explicit non-goals and constraints

- This blueprint does not claim that all infrastructure has already been provisioned.
- It does not mandate a single cloud vendor or one physical server.
- It does not justify training a foundation model before compute/data economics are validated.
- It does not enable browser automation or remote code execution by default.
- It does not authorize sharing private user data between DHARM AI and ORION AI without policy and consent.

**Decision:** DHARM AI is the single platform and governance root. ORION AI is a product built on DHARM AI APIs. Shared infrastructure is centralized; product data and permissions remain isolated.
