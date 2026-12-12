# DHARM AI Unified Intelligence Platform

This is the coordinated integration workstream for DHARM AI, ORION AI, and the ORION OS prototype.

## Unified runtime

- **DHARM AI core:** provider-backed reasoning, bounded tool execution, specialist delegation, evidence checks, and recovery.
- **ORION AI:** user-facing chat and agent interface. It remains the owner of the user's explicit local memory controls and can opt into account-scoped cloud memory.
- **Account memory:** PostgreSQL rows are scoped by the verified session principal AND active tenant membership. The browser cannot select a user or tenant. Cloud synchronization is disabled until the user explicitly enables it. Turning it off revokes consent and deletes the cloud copy; local browser memory and local export backups remain.
- **ORION OS:** a separate ARM64 bare-metal prototype. Its kernel currently boots under QEMU and exercises an SVC path, but it has no network stack, userspace process model, TLS client, or Android hardware driver stack. Therefore a direct live call to DHARM AI from the kernel is not currently possible or safe. This milestone defines a narrow OS-to-companion bridge contract; network/API access belongs in a future userspace or Android companion service, never in EL1 kernel code.

## Memory data contract

- Maximum 12 entries, 300 characters each, 8 tags.
- Categories are constrained to the ORION memory categories.
- Only verified GitHub OAuth session + active membership can access cloud memory.
- Every SQL transaction sets transaction-local `orion.user_id` and `orion.tenant_id`; RLS repeats both constraints.
- No client-supplied identity fields are accepted.
- Cloud sync requires explicit opt-in. Disable operation atomically revokes sync and deletes cloud rows.
- The current local browser store remains the offline source when the user does not opt in.

## Agent platform contract

The current agent runtime is bounded: maximum tool rounds/calls, delegation budget, deadline, safe tool schemas, read-only repository inspection, evidence collection, and independent verifier. Specialist agents are role prompts executed through the same provider, not independently hosted models. The platform must never claim AGI or autonomous system control.

## ORION OS bridge contract

The OS bridge is a versioned message boundary for a future user-space/Android companion:
- request: protocol version, request ID, operation, bounded UTF-8 payload;
- response: same request ID, status, bounded payload;
- no arbitrary memory, kernel pointer, or shell-command exposure;
- kernel only exposes a future transport-neutral mailbox/syscall boundary;
- companion owns TLS, user login, consent, API keys, retry, and audit.
The present kernel has no network/HTTP/TLS capability. Live AI calls are intentionally disabled until a user-space transport and QEMU/device tests exist.

## Rollout gates

1. Apply migration 003 only after a dedicated TLS PostgreSQL database and least-privilege runtime role are provisioned.
2. Configure GitHub OAuth and verify a live login.
3. Test opt-in, cross-device read, disable/delete, tenant isolation, and backup compatibility.
4. Implement and test the ORION OS companion transport separately before claiming live OS integration.
5. Never merge or deploy this branch until all checks and live configuration gates pass.
