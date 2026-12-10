/**
 * PostgreSQL persistence adapter for ORION remote-browser control plane.
 *
 * The caller must provide a trusted pg-compatible Pool. This module never
 * creates a connection from untrusted request data and fails closed when
 * storage is unavailable. Each tenant operation uses transaction-local RLS
 * context; global owner operations are intentionally separate.
 */
const PROVIDER = "cloudflare-browser-run";

function requiredString(value, name) {
  if (typeof value !== "string" || !value.trim()) throw new TypeError(name + " is required");
  return value.trim();
}
function validTenantId(value) {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{2,127}$/.test(value);
}
function validDuration(value) {
  return Number.isInteger(value) && value >= 1000 && value <= 15000;
}
function validMoney(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

export function createPostgresRemoteBrowserStore({ pool, now = () => new Date() } = {}) {
  if (!pool || typeof pool.connect !== "function" || typeof pool.query !== "function") {
    throw new TypeError("A trusted PostgreSQL pool is required");
  }

  async function transaction(work) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch {}
      throw error;
    } finally {
      client.release();
    }
  }

  async function tenantTransaction({ userId, tenantId }, work) {
    requiredString(userId, "userId");
    if (!validTenantId(tenantId)) throw new TypeError("Invalid tenantId");
    return transaction(async client => {
      await client.query("SELECT set_config('orion.user_id', $1, true)", [userId]);
      await client.query("SELECT set_config('orion.tenant_id', $1, true)", [tenantId]);
      return work(client);
    });
  }

  async function resolveUser(authProvider, providerSubject) {
    requiredString(authProvider, "authProvider");
    requiredString(providerSubject, "providerSubject");
    const result = await pool.query(
      "SELECT id::text AS id FROM orion_users WHERE auth_provider=$1 AND provider_subject=$2 AND disabled_at IS NULL",
      [authProvider, providerSubject],
    );
    return result.rows[0] || null;
  }

  async function loadActiveMembership(userId) {
    requiredString(userId, "userId");
    const result = await transaction(async client => {
      await client.query("SELECT set_config('orion.user_id', $1, true)", [userId]);
      return client.query(
        `SELECT m.tenant_id AS "tenantId", m.role
         FROM orion_tenant_memberships m
         JOIN orion_tenants t ON t.id=m.tenant_id
         WHERE m.user_id=$1::uuid AND m.active=true AND m.revoked_at IS NULL
           AND t.disabled_at IS NULL
         ORDER BY m.created_at ASC LIMIT 1`,
        [userId],
      );
    });
    return result.rows[0] ? { ...result.rows[0], active: true } : null;
  }

  async function loadOwnerPolicy(client = pool) {
    const result = await client.query(
      `SELECT enabled, kill_switch AS "killSwitch", provider,
        max_browser_ms AS "maxBrowserMs",
        max_concurrent_sessions AS "maxConcurrentSessions",
        max_spend_minor AS "maxSpendMinor", currency,
        approval_id::text AS "approvalId",
        extract(epoch from approval_expires_at) * 1000 AS "approvalExpiresAt",
        version
       FROM orion_owner_browser_policy WHERE policy_key='global'`,
    );
    const row = result.rows[0];
    return row ? { ...row, approvalExpiresAt: Number(row.approvalExpiresAt) } : null;
  }

  async function saveOwnerPolicyAtomically(policy, { expectedVersion } = {}) {
    if (!policy || typeof policy.enabled !== "boolean" ||
        typeof policy.killSwitch !== "boolean" || policy.provider !== PROVIDER ||
        !validDuration(policy.maxBrowserMs) ||
        !Number.isInteger(policy.maxConcurrentSessions) ||
        policy.maxConcurrentSessions < 1 || policy.maxConcurrentSessions > 3 ||
        !validMoney(policy.maxSpendMinor) || policy.currency !== "INR" ||
        !Number.isInteger(expectedVersion)) return { saved: false, reason: "invalid_policy" };
    return transaction(async client => {
      const result = await client.query(
        `UPDATE orion_owner_browser_policy SET enabled=$1, kill_switch=$2,
          provider=$3, max_browser_ms=$4, max_concurrent_sessions=$5,
          max_spend_minor=$6, currency=$7, approval_id=$8::uuid,
          approval_expires_at=to_timestamp($9 / 1000.0),
          version=version+1, updated_at=now(), updated_by=$10::uuid
         WHERE policy_key='global' AND version=$11
           AND ($1=false OR ($2=false AND $8 IS NOT NULL AND $9 > $12))
         RETURNING version`,
        [policy.enabled, policy.killSwitch, policy.provider, policy.maxBrowserMs,
         policy.maxConcurrentSessions, policy.maxSpendMinor, policy.currency,
         policy.approvalId || null, policy.approvalExpiresAt || null,
         policy.updatedBy || null, expectedVersion, now().getTime()],
      );
      return result.rowCount === 1
        ? { saved: true, version: result.rows[0].version }
        : { saved: false, reason: "policy_version_conflict_or_invalid_approval" };
    });
  }

  async function verifyOwnerApproval({ approvalId, provider = PROVIDER, operation, tenantId, now: nowMs }) {
    if (!approvalId || !validTenantId(tenantId) || typeof operation !== "string") return null;
    const result = await pool.query(
      `SELECT id::text AS "approvalId", tenant_id AS "tenantId", provider,
        operations, max_browser_ms AS "maxBrowserMs",
        max_spend_minor AS "maxSpendMinor",
        extract(epoch from expires_at)*1000 AS "expiresAt"
       FROM orion_browser_approvals
       WHERE id=$1::uuid AND tenant_id=$2 AND provider=$3
         AND revoked_at IS NULL AND expires_at > to_timestamp($4/1000.0)
         AND $5 = ANY(operations)`,
      [approvalId, tenantId, provider, nowMs, operation],
    );
    const row = result.rows[0];
    return row ? { ...row, valid: true, expiresAt: Number(row.expiresAt) } : null;
  }

  async function reserveUsageAtomically({
    approvalId, tenantId, provider = PROVIDER, operation,
    maxBrowserMs, idempotencyKey, reservedSpendMinor,
  }) {
    if (!approvalId || !validTenantId(tenantId) || provider !== PROVIDER ||
        typeof operation !== "string" || !validDuration(maxBrowserMs) ||
        typeof idempotencyKey !== "string" || !idempotencyKey.trim() ||
        idempotencyKey.length > 200 || !validMoney(reservedSpendMinor)) {
      return { reserved: false, reason: "invalid_reservation_request" };
    }
    return tenantTransaction({ userId: "00000000-0000-0000-0000-000000000000", tenantId }, async client => {
      // This function is intentionally not exposed as production-ready until
      // caller supplies the authenticated internal user UUID. See reserveForUser.
      return { reserved: false, reason: "authenticated_user_context_required" };
    }).catch(() => ({ reserved: false, reason: "usage_ledger_unavailable" }));
  }

  async function reserveForUser({
    userId, approvalId, tenantId, provider = PROVIDER, operation,
    maxBrowserMs, idempotencyKey, reservedSpendMinor,
  }) {
    if (!validTenantId(tenantId) || !validDuration(maxBrowserMs) ||
        typeof idempotencyKey !== "string" || !idempotencyKey.trim() ||
        idempotencyKey.length > 200 || !validMoney(reservedSpendMinor)) {
      return { reserved: false, reason: "invalid_reservation_request" };
    }
    try {
      return await tenantTransaction({ userId, tenantId }, async client => {
        const policy = await client.query(
          "SELECT enabled, kill_switch, max_concurrent_sessions, max_spend_minor FROM orion_owner_browser_policy WHERE policy_key='global' FOR UPDATE",
        );
        const p = policy.rows[0];
        if (!p || !p.enabled || p.kill_switch) return { reserved: false, reason: "browser_disabled" };
        const approval = await client.query(
          `SELECT id, max_spend_minor, max_browser_ms FROM orion_browser_approvals
           WHERE id=$1::uuid AND tenant_id=$2 AND provider=$3 AND revoked_at IS NULL
             AND expires_at > now() AND $4 = ANY(operations)
           FOR UPDATE`,
          [approvalId, tenantId, provider, operation],
        );
        const a = approval.rows[0];
        if (!a || maxBrowserMs > a.max_browser_ms) return { reserved: false, reason: "approval_invalid" };
        const duplicate = await client.query(
          "SELECT id::text AS id, state FROM orion_usage_reservations WHERE tenant_id=$1 AND idempotency_key=$2",
          [tenantId, idempotencyKey],
        );
        if (duplicate.rows[0]) {
          return { reserved: false, reason: "idempotency_key_already_used", reservationId: duplicate.rows[0].id };
        }
        const totals = await client.query(
          `SELECT COALESCE(sum(reserved_spend_minor),0)::bigint AS spend
           FROM orion_usage_reservations WHERE approval_id=$1::uuid
             AND state IN ('reserved','settled')`,
          [approvalId],
        );
        const active = await client.query(
          `SELECT count(*)::int AS count FROM orion_browser_sessions
           WHERE tenant_id=$1 AND state IN ('allocating','active','terminating')
             AND expires_at > now()`,
          [tenantId],
        );
        const used = Number(totals.rows[0].spend);
        if (!Number.isSafeInteger(used) || used + reservedSpendMinor > Number(a.max_spend_minor) ||
            used + reservedSpendMinor > Number(p.max_spend_minor) ||
            active.rows[0].count >= p.max_concurrent_sessions) {
          return { reserved: false, reason: "spend_or_concurrency_limit" };
        }
        const inserted = await client.query(
          `INSERT INTO orion_usage_reservations
            (approval_id, tenant_id, provider, operation, idempotency_key,
             reserved_spend_minor, reserved_browser_ms, state)
           VALUES ($1::uuid,$2,$3,$4,$5,$6,$7,'reserved')
           RETURNING id::text AS "reservationId"`,
          [approvalId, tenantId, provider, operation, idempotencyKey, reservedSpendMinor, maxBrowserMs],
        );
        return { reserved: true, reservationId: inserted.rows[0].reservationId };
      });
    } catch {
      return { reserved: false, reason: "usage_ledger_unavailable" };
    }
  }

  async function registerSession({ userId, tenantId, reservationId, expiresAt }) {
    if (!validTenantId(tenantId) || typeof reservationId !== "string" ||
        !Number.isFinite(expiresAt) || expiresAt <= now().getTime()) {
      throw new TypeError("Invalid browser session registration");
    }
    return tenantTransaction({ userId, tenantId }, async client => {
      const result = await client.query(
        `INSERT INTO orion_browser_sessions
          (reservation_id, tenant_id, user_id, provider, state, expires_at)
         VALUES ($1::uuid,$2,$3::uuid,$4,'allocating',to_timestamp($5/1000.0))
         RETURNING id::text AS id`,
        [reservationId, tenantId, userId, PROVIDER, expiresAt],
      );
      return result.rows[0];
    });
  }

  async function listActiveSessionsForKillSwitch() {
    return pool.query(
      `SELECT id::text AS id, tenant_id AS "tenantId",
        provider_session_id AS "providerSessionId", state
       FROM orion_browser_sessions
       WHERE state IN ('allocating','active','terminating') AND expires_at > now()
       ORDER BY created_at ASC`,
    ).then(result => result.rows);
  }

  return Object.freeze({
    transaction, tenantTransaction, resolveUser, loadActiveMembership,
    loadOwnerPolicy, saveOwnerPolicyAtomically, verifyOwnerApproval,
    reserveUsageAtomically, reserveForUser, registerSession,
    listActiveSessionsForKillSwitch,
  });
}
