/**
 * Server-side tenant identity resolver.
 *
 * Never accept tenant IDs from request bodies, query strings, cookies, or
 * browser page content. Production adapters must resolve the signed-in user
 * from the app's real authentication provider and load active membership from
 * a durable database. Missing auth or membership adapters deny access.
 */
export function createTenantIdentityResolver({
  resolveAuthenticatedUser,
  loadActiveMembership,
} = {}) {
  return async function resolveTenantIdentity(request) {
    if (typeof resolveAuthenticatedUser !== "function" ||
        typeof loadActiveMembership !== "function") {
      return { ok: false, reason: "tenant_identity_dependencies_missing" };
    }
    let user;
    try { user = await resolveAuthenticatedUser(request); } catch {
      return { ok: false, reason: "authentication_unavailable" };
    }
    if (!user || user.authenticated !== true ||
        typeof user.subject !== "string" || !user.subject.trim()) {
      return { ok: false, reason: "authentication_required" };
    }
    let membership;
    try { membership = await loadActiveMembership(user.subject); } catch {
      return { ok: false, reason: "tenant_membership_unavailable" };
    }
    if (!membership || membership.active !== true ||
        typeof membership.tenantId !== "string" ||
        !/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,127}$/.test(membership.tenantId)) {
      return { ok: false, reason: "active_tenant_membership_required" };
    }
    return Object.freeze({
      ok: true,
      userId: user.subject,
      tenantId: membership.tenantId,
      role: typeof membership.role === "string" ? membership.role : "member",
    });
  };
}
