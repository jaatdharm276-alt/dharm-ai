# ORION Remote Cloud Browser — implementation status

Updated: 2026-12-10
Branch: `feat/orion-remote-cloud-browser-runtime`
Release state: **NOT production-ready; do not merge or deploy without owner approval.**

This document distinguishes tested code boundaries from connected production services. A passing unit test or build is not proof of a live Cloudflare browser, durable database, real account login, or production kill switch.

## Six implementation workstreams

| Workstream | Implemented in this branch | Still required before release |
|---|---|---|
| 1. Real authentication and durable database | Fail-closed adapter contracts exist in `orion-tenant-identity`, `orion-owner-control`, and `orion-spend-authorization`. | Select and connect a real authentication provider and transactional database. Store users, memberships, owner policy, approvals, reservations, session registry, and append-only audit events. Add migrations, backup/recovery, and concurrency tests. |
| 2. Owner control room | Owner-only status and kill-switch control-plane module exists. | Connect owner MFA/session authentication, durable policy store, owner UI/API, approval creation/revocation, audit history, and recovery controls. No public owner route is enabled by this module alone. |
| 3. Tenant-specific browser sessions and storage | Tenant resolver derives tenant identity from authenticated principal plus active membership; composed gate now requires this identity before spend authorization. | Wire every browser/file/task/storage route to the same tenant identity. Use per-task ephemeral browser contexts and tenant-scoped object keys; test cross-tenant read/write/delete attempts. Existing anonymous workspace cookie is not an authenticated tenant identity. |
| 4. Emergency kill switch | Owner module persists the disabled/kill-switch policy before attempting session termination. Composed gate checks owner policy before reserving spend. | Connect a durable cross-instance active-session registry and Cloudflare session DELETE operations. Test concurrent allocation/kill races, provider outage, and sessions created during shutdown. Until this is connected, kill switch is not globally active. |
| 5. Website and Android integration | Existing workspace UI and Android local WebView path exist; the provider adapter and composed authorization gate are separate server-side building blocks. | Replace/extend local-only browser actions with authenticated server endpoints using the composed gate. Add browser session lifecycle/status UI, explicit user confirmations, cancellation, download scanning, and Android/website E2E tests. |
| 6. Security, live tests, build and release | Provider adapter, URL checks, unit tests, CI workflow, dependency audit, and production build are present. Latest confirmed CI run #40 passed. | Verify Cloudflare account plan/terms and billing controls; connect credentials; validate DNS/IP egress protections and redirects/subresources; run live preview tests, session cleanup and kill-switch tests; owner review. No live provider test has run. |

## Authorization order

The new `createRemoteBrowserRequestGate` composes the security boundaries in this order:

1. Resolve the authenticated user and active tenant membership server-side.
2. Read owner policy; deny if unavailable, disabled, or kill switch is active.
3. Validate operation and idempotency key.
4. Request owner-approval verification and atomic spend reservation.
5. Return only the server-resolved tenant and bounded approval/reservation grant.

It never trusts a tenant ID supplied by a browser request. Missing dependencies, invalid approval, missing reservation, and unknown policy fail closed. This is still an injectable gate; it is not connected to a production route or database.

## Cloudflare network boundary

Cloudflare Browser Run session guardrails can restrict HTTP/HTTPS requests to permitted hostnames and remain fixed for the session lifetime. They are useful defense-in-depth, but hostname allowlisting alone is not evidence of DNS-resolution/IP-range enforcement or complete SSRF protection. The release gate therefore remains blocked until the deployed browser network path is verified against private, loopback, link-local, metadata, IPv4/IPv6 alternate forms, redirects, and DNS-rebinding cases. If this cannot be enforced, arbitrary public browsing must remain disabled.

## Hard budget and release rules

- Owner out-of-pocket budget remains ₹0 unless a separate explicit approval specifies provider, amount, and time window.
- No automatic upgrade, top-up, card attachment, paid resource, or billed test.
- A subscription is not authorization to spend.
- No merge, production deployment, or live Cloudflare session is authorized by this work.
- Do not label the feature production-ready until all six workstreams and the release gates in `ORION-PRIVACY-FIRST-SPEND-SAFETY.md` are proven.
