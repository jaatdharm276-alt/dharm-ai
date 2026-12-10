/**
 * Single fail-closed entry gate for every remote-browser task.
 * This composes the existing identity, owner-control, and atomic-spend
 * boundaries. It does not provide persistence or authentication itself.
 */
export function createRemoteBrowserRequestGate({
  resolveTenantIdentity,
  ownerControl,
  authorizeSpend,
} = {}) {
  return async function authorizeRemoteBrowserRequest(request, intent = {}) {
    if (typeof resolveTenantIdentity !== "function" ||
        !ownerControl || typeof ownerControl.getStatus !== "function" ||
        typeof authorizeSpend !== "function") {
      return { allowed: false, reason: "remote_browser_gate_dependencies_missing" };
    }

    let identity;
    try { identity = await resolveTenantIdentity(request); } catch {
      return { allowed: false, reason: "tenant_identity_resolution_failed" };
    }
    if (!identity || identity.ok !== true ||
        typeof identity.tenantId !== "string" || !identity.tenantId ||
        typeof identity.userId !== "string" || !identity.userId) {
      return { allowed: false, reason: identity?.reason || "tenant_identity_denied" };
    }

    let ownerStatus;
    try { ownerStatus = await ownerControl.getStatus(request); } catch {
      return { allowed: false, reason: "owner_control_unavailable" };
    }
    if (!ownerStatus || ownerStatus.ok !== true || !ownerStatus.policy ||
        ownerStatus.policy.enabled !== true ||
        ownerStatus.policy.killSwitch !== false ||
        ownerStatus.policy.provider !== "cloudflare-browser-run") {
      return { allowed: false, reason: ownerStatus?.reason || "owner_browser_disabled" };
    }

    if (typeof intent.operation !== "string" || !intent.operation ||
        typeof intent.idempotencyKey !== "string" || !intent.idempotencyKey) {
      return { allowed: false, reason: "invalid_browser_intent" };
    }

    let grant;
    try {
      grant = await authorizeSpend({
        provider: "cloudflare-browser-run",
        operation: intent.operation,
        userId: identity.userId,
        tenantId: identity.tenantId,
        reservedSpendMinor: intent.reservedSpendMinor,
        idempotencyKey: intent.idempotencyKey,
      });
    } catch {
      return { allowed: false, reason: "spend_authorization_unavailable" };
    }
    if (!grant || grant.allowed !== true ||
        typeof grant.approvalId !== "string" || !grant.approvalId ||
        typeof grant.reservationId !== "string" || !grant.reservationId ||
        !Number.isFinite(grant.maxBrowserMs) || grant.maxBrowserMs < 1000) {
      return { allowed: false, reason: grant?.reason || "spend_authorization_denied" };
    }

    return Object.freeze({
      allowed: true,
      userId: identity.userId,
      tenantId: identity.tenantId,
      role: identity.role || "member",
      approvalId: grant.approvalId,
      reservationId: grant.reservationId,
      maxBrowserMs: Math.min(grant.maxBrowserMs, ownerStatus.policy.maxBrowserMs, 15000),
    });
  };
}
