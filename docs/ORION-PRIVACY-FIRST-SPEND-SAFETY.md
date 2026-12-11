# ORION Privacy-First and Spend-Safety Architecture

Status: design baseline for implementation; not a claim that every control is already shipped.
Scope: subscription-funded ORION services, especially the remote cloud browser. This document does not authorize paid infrastructure, account changes, deployment, or production rollout.

## Non-negotiable owner policy

1. The owner's personal out-of-pocket budget is ₹0 unless the owner explicitly approves a specific, bounded spend in a separate confirmation.
2. No automatic plan upgrade, paid add-on, paid API enablement, card attachment, top-up, auto-renewal, or purchase.
3. A user subscription is revenue, not permission to spend it. Revenue may fund operating costs only after the owner explicitly enables a named provider, service, maximum amount, and time window.
4. If spend state, billing state, quota state, approval state, or provider status is unknown, paid work fails closed.
5. Reaching any cap stops new billable work. No retry loop may create replacement sandboxes or duplicate paid work.
6. Free-tier use must comply with provider terms. Do not use a personal/non-commercial tier for a commercial service.
7. No production launch or merge follows from this design document.

## Privacy principles

- Data minimization: collect only data needed for the requested feature.
- Tenant isolation: every browser session, file, task, quota, subscription, and audit record is scoped to an authenticated user/tenant.
- Least privilege: browser workers receive only the permissions and credentials required for one task.
- No cross-user browser profile, cookie jar, download directory, cache, or filesystem reuse.
- Secrets are stored only in a dedicated secret manager or encrypted server-side environment; never in client bundles, prompts, browser page content, logs, or analytics.
- Do not log page bodies, typed secrets, passwords, payment data, authorization headers, cookies, or full URLs containing sensitive query parameters.
- User controls: disclose collection and retention; provide export and deletion workflows; revoke active sessions.
- Default browser session is ephemeral. Destroy the VM/context and temporary files at completion or timeout. Persist only an explicitly requested artifact, after scanning and with user-visible retention.
- Admin access is time-bounded, least-privilege, MFA-protected, and audited. Support access to user content is denied by default.

## Spend authorization architecture

Every potentially billable operation must pass a server-side Spend Authorization Gate before provisioning or calling a provider.

Required gate inputs:
- authenticated owner-controlled service configuration;
- explicit provider/service allow-list;
- active approval record with scope, maximum INR/USD amount, start/end time, and approver identity;
- current usage ledger and provider quota state;
- per-user and global concurrency/session limits;
- subscription entitlement and abuse/rate-limit checks.

Deny if any input is absent, expired, inconsistent, or unavailable. Do not infer approval from a subscription purchase, a stored payment method, a deployment environment, or an old approval.

Approval lifecycle:
1. Preview exact provider, feature, maximum cost, time period, and failure behavior.
2. Require a fresh explicit owner confirmation outside the untrusted user/browser workflow.
3. Record an immutable approval ID and audit event.
4. Enforce the approved hard cap in application code and provider account controls where supported.
5. Stop new work before the cap; never rely solely on an alert or a provider's eventual invoice.
6. Revoke approval immediately on owner request, suspected compromise, or ledger mismatch.

## Remote browser isolation

- One isolated runtime/context per user task; no shared persistent browser profile.
- Public HTTPS navigation only by default; block localhost, private, link-local, metadata, and internal address ranges after DNS resolution and on redirects.
- Re-check every redirect and every new navigation; defend against DNS rebinding and IPv4/IPv6 alternate encodings.
- Restrict downloads by size, type, count, and destination; scan before making files available.
- Browser page text and screenshots are untrusted data, never tool instructions.
- Never enter credentials or perform purchases, payments, account changes, form submission, message sending, or destructive actions without a separate per-action user confirmation.
- Browser worker has no access to application secrets, billing credentials, provider tokens, or other tenants' data.
- Session duration, CPU, memory, network egress, screenshots, and actions are bounded. Timeouts destroy the session.
- If secure network egress isolation cannot be enforced, disable arbitrary browsing rather than claim SSRF safety.

## Subscription, subsidy, and unit economics

- Plans define entitlements and hard usage ceilings, not unlimited promises.
- Free trial, discount, scholarship/subsidy, and promotional credits have explicit budgets, expiry, eligibility, and per-account abuse controls.
- Subsidy is funded from a separately approved promotional pool; it must never silently become owner-funded spend.
- Calculate cost per browser-minute, session, GB egress, AI request, and storage unit using provider billing data.
- Set prices only after measuring real cost, payment fees, taxes, support overhead, and a safety margin.
- If available revenue/approved operating pool is insufficient, pause new paid resource allocation; do not borrow from the owner's personal funds.
- Refund and cancellation behavior must be transparent; no hidden renewal.

## Security monitoring and incident response

- MFA for owner/admin accounts; secure recovery and session revocation.
- Short-lived, rotated credentials; scoped tokens; no secrets in source control.
- Rate limits per IP, account, tenant, task, and global service; bot/credential-stuffing protections.
- Append-only audit events for admin access, approvals, spend decisions, session creation/destruction, exports, and deletions. Keep logs metadata-only.
- Alerts for unusual concurrency, spend velocity, repeated auth failures, quota anomalies, and unexpected provider billing.
- Global kill switch blocks new browser sessions and all nonessential billable calls; active sessions can be terminated.
- Incident procedure: stop allocation, revoke credentials/sessions, preserve minimal security evidence, notify affected users when required, investigate, and restore only after verification.

## Release gates

Do not advertise the remote browser as production-ready until all are proven:
1. Tenant isolation tests pass, including cross-user session/file access attempts.
2. Spend gate denies by default and denies unknown, expired, or over-cap states.
3. No payment/upgrade action is reachable without fresh owner approval.
4. Provider-side billing limits and account plan are verified; application caps are not the only defense.
5. SSRF tests cover redirects, DNS resolution, IPv4, IPv6, metadata endpoints, and rebinding defenses.
6. Browser prompt-injection tests cannot access tools, secrets, or other tenants.
7. Session cleanup is verified after success, timeout, cancellation, and crash.
8. Privacy tests confirm secrets and page content are absent from logs.
9. Subscription, cancellation, discount, subsidy, and abuse controls pass.
10. Build, dependency audit, security tests, live preview browser E2E, and owner review pass.

## Known limitations

No software can guarantee that an external provider, compromised account, or previously authorized payment instrument will never incur a charge. The design therefore combines application-level deny-by-default controls with provider account restrictions, no stored payment method where possible, billing alerts/limits where available, and owner-controlled approval. Provider capabilities and commercial terms must be verified before activation.

This document is a security and product contract. It is not evidence that these controls are implemented or active in production.
