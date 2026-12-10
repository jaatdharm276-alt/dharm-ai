/**
 * Owner-only control plane for remote browser allocation.
 * Production adapters must use durable, strongly-consistent storage shared by
 * all app instances. This module supplies no fake persistence or auth.
 */
const PROVIDERS = new Set(["cloudflare-browser-run"]);
function validPolicy(p) {
  return !!p && typeof p.enabled === "boolean" && typeof p.killSwitch === "boolean" &&
    PROVIDERS.has(p.provider) && Number.isInteger(p.maxBrowserMs) &&
    p.maxBrowserMs >= 1000 && p.maxBrowserMs <= 15000 &&
    Number.isInteger(p.maxConcurrentSessions) && p.maxConcurrentSessions >= 1 &&
    p.maxConcurrentSessions <= 3 && Number.isInteger(p.maxSpendMinor) &&
    p.maxSpendMinor >= 0 && p.currency === "INR" &&
    Number.isFinite(p.approvalExpiresAt);
}
export function createOwnerBrowserControl({
  authenticateOwner, loadPolicy, savePolicyAtomically,
  terminateActiveSessions, appendAuditEvent, now = () => Date.now(),
} = {}) {
  const ready = [authenticateOwner, loadPolicy, savePolicyAtomically,
    terminateActiveSessions, appendAuditEvent].every(fn => typeof fn === "function");
  async function owner(request) {
    if (!ready) return { ok: false, reason: "owner_control_dependencies_missing" };
    let identity;
    try { identity = await authenticateOwner(request); } catch {
      return { ok: false, reason: "owner_authentication_failed" };
    }
    if (!identity || identity.isOwner !== true || typeof identity.subject !== "string" || !identity.subject)
      return { ok: false, reason: "owner_only" };
    return { ok: true, identity };
  }
  async function getStatus(request) {
    const auth = await owner(request);
    if (!auth.ok) return auth;
    let p;
    try { p = await loadPolicy(); } catch { return { ok: false, reason: "control_policy_unavailable" }; }
    if (!validPolicy(p)) return { ok: false, reason: "control_policy_invalid" };
    return { ok: true, policy: {
      enabled: p.enabled, killSwitch: p.killSwitch, provider: p.provider,
      maxBrowserMs: p.maxBrowserMs, maxConcurrentSessions: p.maxConcurrentSessions,
      maxSpendMinor: p.maxSpendMinor, currency: p.currency, approvalExpiresAt: p.approvalExpiresAt,
    }};
  }
  async function activateKillSwitch(request, reason = "owner_emergency_stop") {
    const auth = await owner(request);
    if (!auth.ok) return auth;
    let p;
    try { p = await loadPolicy(); } catch { return { ok: false, reason: "control_policy_unavailable" }; }
    if (!validPolicy(p)) return { ok: false, reason: "control_policy_invalid" };
    const stopped = { ...p, enabled: false, killSwitch: true, updatedAt: now(), updatedBy: auth.identity.subject };
    try {
      const saved = await savePolicyAtomically(stopped, { expectedVersion: p.version });
      if (!saved || saved.saved !== true) return { ok: false, reason: "kill_switch_persistence_failed" };
    } catch { return { ok: false, reason: "kill_switch_persistence_failed" }; }
    let termination;
    try { termination = await terminateActiveSessions({ reason: String(reason).slice(0,160), initiatedBy: auth.identity.subject }); }
    catch { termination = { completed: false, terminated: 0 }; }
    try {
      await appendAuditEvent({ type: "browser.kill_switch.activated", actor: auth.identity.subject,
        at: now(), terminationCompleted: termination?.completed === true,
        terminatedSessions: Number.isInteger(termination?.terminated) ? termination.terminated : 0 });
    } catch { /* A failed audit write must never re-enable allocation. */ }
    return { ok: true, killSwitch: true, allocationBlocked: true,
      terminationCompleted: termination?.completed === true,
      terminatedSessions: Number.isInteger(termination?.terminated) ? termination.terminated : 0 };
  }
  return Object.freeze({ getStatus, activateKillSwitch });
}
export { validPolicy as isValidOwnerBrowserPolicy };
