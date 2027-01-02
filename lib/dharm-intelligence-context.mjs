const ALLOWED_TASK_MODES = new Set(["chat", "study", "work", "content", "agent"]);
const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{2,127}$/;

/**
 * Builds the canonical, server-trusted context shared by DHARM AI request
 * orchestration. Identity must come from resolveOrionTenantIdentity(); never
 * pass request-body identity fields here.
 */
export function createDharmIntelligenceContext({
  identity,
  taskMode = "chat",
  requestIdFactory,
} = {}) {
  if (!identity || identity.ok !== true ||
      typeof identity.userId !== "string" || !identity.userId.trim() ||
      typeof identity.tenantId !== "string" || !ID_PATTERN.test(identity.tenantId)) {
    return { ok: false, reason: "trusted_tenant_identity_required" };
  }

  const mode = typeof taskMode === "string" ? taskMode.trim().toLowerCase() : "chat";
  if (!ALLOWED_TASK_MODES.has(mode)) {
    return { ok: false, reason: "unsupported_task_mode" };
  }

  const makeRequestId = typeof requestIdFactory === "function"
    ? requestIdFactory
    : () => globalThis.crypto?.randomUUID?.();

  let requestId;
  try { requestId = makeRequestId(); } catch {
    return { ok: false, reason: "request_id_generation_failed" };
  }
  if (typeof requestId !== "string" ||
      !/^[a-zA-Z0-9_-]{16,80}$/.test(requestId)) {
    return { ok: false, reason: "invalid_request_id" };
  }

  return Object.freeze({
    ok: true,
    requestId,
    principal: Object.freeze({
      userId: identity.userId,
      tenantId: identity.tenantId,
      role: typeof identity.role === "string" ? identity.role : "member",
    }),
    taskMode: mode,
  });
}

export function isDharmIntelligenceContext(value) {
  return Boolean(
    value && value.ok === true &&
    typeof value.requestId === "string" &&
    value.principal && typeof value.principal.userId === "string" &&
    typeof value.principal.tenantId === "string" &&
    ALLOWED_TASK_MODES.has(value.taskMode)
  );
}
