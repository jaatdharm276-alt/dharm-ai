/**
 * Fail-closed spend authorization gate.
 *
 * This is an orchestration boundary, not a database. Production callers must
 * inject an authenticated owner-approval verifier and a durable atomic
 * reservation implementation (e.g. transactional SQL). Missing dependencies
 * always deny; never replace the atomic reservation with an in-memory counter.
 */
export function createSpendAuthorizationGate({
  loadPolicy,
  verifyOwnerApproval,
  reserveUsageAtomically,
  estimateSpendMinor,
  now = () => Date.now(),
} = {}) {
  return async function authorizeSpend(intent) {
    if (typeof loadPolicy !== "function" ||
        typeof verifyOwnerApproval !== "function" ||
        typeof reserveUsageAtomically !== "function" ||
        typeof estimateSpendMinor !== "function") {
      return { allowed: false, reason: "authorization_dependencies_missing" };
    }
    if (!intent || typeof intent !== "object" ||
        typeof intent.provider !== "string" ||
        typeof intent.operation !== "string" ||
        typeof intent.tenantId !== "string" || !intent.tenantId) {
      return { allowed: false, reason: "invalid_intent" };
    }

    let policy;
    try { policy = await loadPolicy(); } catch {
      return { allowed: false, reason: "policy_unavailable" };
    }
    if (!policy || policy.enabled !== true || policy.killSwitch !== false ||
        policy.provider !== intent.provider) {
      return { allowed: false, reason: "provider_disabled_or_kill_switch" };
    }

    let approval;
    try {
      approval = await verifyOwnerApproval({
        approvalId: policy.approvalId,
        provider: intent.provider,
        operation: intent.operation,
        userId: intent.userId,
        tenantId: intent.tenantId,
        now: now(),
      });
    } catch {
      return { allowed: false, reason: "approval_verification_failed" };
    }
    if (!approval || approval.valid !== true ||
        approval.approvalId !== policy.approvalId ||
        approval.provider !== intent.provider ||
        approval.tenantId !== intent.tenantId ||
        !Array.isArray(approval.operations) ||
        !approval.operations.includes(intent.operation) ||
        !Number.isFinite(approval.expiresAt) || approval.expiresAt <= now() ||
        !Number.isFinite(approval.maxBrowserMs) || approval.maxBrowserMs <= 0) {
      return { allowed: false, reason: "approval_missing_expired_or_out_of_scope" };
    }

    const maxBrowserMs = Math.min(approval.maxBrowserMs, policy.maxBrowserMs || 15000, 15000);
    let reservedSpendMinor;
    try {
      reservedSpendMinor = await estimateSpendMinor({
        provider: intent.provider,
        operation: intent.operation,
        maxBrowserMs,
        approval,
      });
    } catch {
      return { allowed: false, reason: "spend_estimate_unavailable" };
    }
    if (!Number.isSafeInteger(reservedSpendMinor) || reservedSpendMinor < 0 ||
        reservedSpendMinor > approval.maxSpendMinor) {
      return { allowed: false, reason: "spend_estimate_invalid_or_over_approval" };
    }

    // This operation must be transactional/atomic across all app instances.
    // The amount is calculated by a trusted server-side estimator, never by
    // browser request input. It reserves exposure before provider allocation.
    let reservation;
    try {
      reservation = await reserveUsageAtomically({
        approvalId: approval.approvalId,
        userId: intent.userId,
        tenantId: intent.tenantId,
        provider: intent.provider,
        operation: intent.operation,
        maxBrowserMs,
        reservedSpendMinor,
        idempotencyKey: intent.idempotencyKey,
        reservedSpendMinor: intent.reservedSpendMinor,
      });
    } catch {
      return { allowed: false, reason: "usage_ledger_unavailable" };
    }
    if (!reservation || reservation.reserved !== true ||
        typeof reservation.reservationId !== "string" || !reservation.reservationId) {
      return { allowed: false, reason: "quota_or_atomic_reservation_denied" };
    }
    return {
      allowed: true,
      approvalId: approval.approvalId,
      reservationId: reservation.reservationId,
      maxBrowserMs,
    };
  };
}
