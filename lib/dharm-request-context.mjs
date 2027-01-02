import { resolveOrionTenantIdentity } from "./orion-auth-identity.mjs";
import { createDharmIntelligenceContext } from "./dharm-intelligence-context.mjs";

/**
 * Resolve authenticated tenant identity once and build the canonical context
 * shared by DHARM Chat, Agent, memory and knowledge retrieval.
 *
 * Failure is represented as a denied context; callers may continue public
 * chat, but must not use tenant-scoped stores without identity.ok === true.
 */
export async function resolveDharmRequestContext(
  request,
  taskMode = "chat",
  { resolveIdentity = resolveOrionTenantIdentity, requestIdFactory } = {},
) {
  if (typeof resolveIdentity !== "function") {
    return { ok: false, reason: "tenant_identity_resolver_unavailable", identity: null };
  }

  let identity;
  try {
    identity = await resolveIdentity(request);
  } catch {
    return { ok: false, reason: "tenant_identity_unavailable", identity: null };
  }
  if (!identity?.ok) {
    return {
      ok: false,
      reason: typeof identity?.reason === "string" ? identity.reason : "tenant_identity_required",
      identity: null,
    };
  }

  const context = createDharmIntelligenceContext({
    identity,
    taskMode,
    ...(requestIdFactory ? { requestIdFactory } : {}),
  });
  if (!context.ok) return { ...context, identity: null };
  return Object.freeze({ ok: true, identity, context });
}
