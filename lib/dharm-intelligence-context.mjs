const ALLOWED_TASK_MODES = new Set(["chat", "study", "work", "content", "agent"]);
const TENANT_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{2,127}$/;
const REQUEST_ID_PATTERN = /^[a-zA-Z0-9_-]{16,80}$/;
const CONTROL_CHARACTERS = /[\\u0000-\\u001f\\u007f]/;

function normalizePrincipalText(value, maxLength) {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  if (!normalized || normalized.length > maxLength || CONTROL_CHARACTERS.test(normalized)) return null;
  return normalized;
}

function isValidPrincipal(principal) {
  return Boolean(
    principal &&
    normalizePrincipalText(principal.userId, 256) === principal.userId &&
    typeof principal.tenantId === "string" &&
    TENANT_ID_PATTERN.test(principal.tenantId) &&
    normalizePrincipalText(principal.role, 64) === principal.role
  );
}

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
  const userId = normalizePrincipalText(identity?.userId, 256);
  const tenantId = typeof identity?.tenantId === "string" ? identity.tenantId : "";
  const role = normalizePrincipalText(identity?.role, 64) || "member";
  if (!identity || identity.ok !== true || !userId ||
      !TENANT_ID_PATTERN.test(tenantId)) {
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
  if (typeof requestId !== "string" || !REQUEST_ID_PATTERN.test(requestId)) {
    return { ok: false, reason: "invalid_request_id" };
  }

  return Object.freeze({
    ok: true,
    requestId,
    principal: Object.freeze({ userId, tenantId, role }),
    taskMode: mode,
  });
}

export function isDharmIntelligenceContext(value) {
  return Boolean(
    value && value.ok === true &&
    typeof value.requestId === "string" &&
    REQUEST_ID_PATTERN.test(value.requestId) &&
    isValidPrincipal(value.principal) &&
    ALLOWED_TASK_MODES.has(value.taskMode)
  );
}
