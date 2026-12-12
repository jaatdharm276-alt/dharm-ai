import { normalizeMemories, MAX_MEMORY_ITEMS } from "./orion-memory.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function assertIdentity(identity) {
  if (!identity || typeof identity.userId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(identity.userId) ||
      typeof identity.tenantId !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9_-]{2,127}$/.test(identity.tenantId)) {
    throw new TypeError("A verified ORION user and tenant identity is required.");
  }
}
export function createPostgresMemoryStore({ pool } = {}) {
  if (!pool || typeof pool.connect !== "function") throw new TypeError("A trusted PostgreSQL pool is required.");
  async function transaction(identity, work) {
    assertIdentity(identity);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('orion.user_id', $1, true)", [identity.userId]);
      await client.query("SELECT set_config('orion.tenant_id', $1, true)", [identity.tenantId]);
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
  async function getSyncState(identity) {
    return transaction(identity, async client => {
      const result = await client.query(
        `SELECT enabled, granted_at AS "grantedAt", revoked_at AS "revokedAt"
         FROM orion_memory_sync_preferences WHERE user_id=$1::uuid AND tenant_id=$2`,
        [identity.userId, identity.tenantId],
      );
      return result.rows[0] || { enabled: false, grantedAt: null, revokedAt: null };
    });
  }
  async function listMemories(identity) {
    return transaction(identity, async client => {
      const preference = await client.query(
        "SELECT enabled FROM orion_memory_sync_preferences WHERE user_id=$1::uuid AND tenant_id=$2",
        [identity.userId, identity.tenantId],
      );
      if (preference.rows[0]?.enabled !== true) return [];
      const result = await client.query(
        `SELECT id::text AS id, content AS text, category, tags, pinned,
          created_at AS "createdAt", updated_at AS "updatedAt", expires_at AS "expiresAt"
         FROM orion_user_memories
         WHERE user_id=$1::uuid AND tenant_id=$2
           AND (expires_at IS NULL OR expires_at > now())
         ORDER BY pinned DESC, updated_at DESC LIMIT $3`,
        [identity.userId, identity.tenantId, MAX_MEMORY_ITEMS],
      );
      return normalizeMemories(result.rows);
    });
  }
  async function setSyncAndReplace(identity, { enabled, memories = [] } = {}) {
    if (typeof enabled !== "boolean") throw new TypeError("Explicit memory sync consent is required.");
    const normalized = normalizeMemories(memories);
    if (normalized.length > MAX_MEMORY_ITEMS) throw new RangeError("Too many memory items.");
    return transaction(identity, async client => {
      if (!enabled) {
        // Delete while the existing consent row still permits RLS access, then revoke.
        await client.query("DELETE FROM orion_user_memories WHERE user_id=$1::uuid AND tenant_id=$2", [identity.userId, identity.tenantId]);
        await client.query(
          `INSERT INTO orion_memory_sync_preferences (user_id, tenant_id, enabled, revoked_at, updated_at)
           VALUES ($1::uuid,$2,false,now(),now())
           ON CONFLICT (user_id,tenant_id) DO UPDATE
             SET enabled=false, revoked_at=now(), updated_at=now()`,
          [identity.userId, identity.tenantId],
        );
        return { enabled: false, memories: [] };
      }
      await client.query(
        `INSERT INTO orion_memory_sync_preferences (user_id, tenant_id, enabled, granted_at, revoked_at, updated_at)
         VALUES ($1::uuid,$2,true,now(),NULL,now())
         ON CONFLICT (user_id,tenant_id) DO UPDATE
           SET enabled=true, granted_at=COALESCE(orion_memory_sync_preferences.granted_at,now()),
               revoked_at=NULL, updated_at=now()`,
        [identity.userId, identity.tenantId],
      );
      await client.query("DELETE FROM orion_user_memories WHERE user_id=$1::uuid AND tenant_id=$2", [identity.userId, identity.tenantId]);
      for (const item of normalized) {
        await client.query(
          `INSERT INTO orion_user_memories
            (id,user_id,tenant_id,content,category,tags,pinned,created_at,updated_at,expires_at)
           VALUES (COALESCE($1::uuid,gen_random_uuid()),$2::uuid,$3,$4,$5,$6,$7,
                   COALESCE($8::timestamptz,now()),COALESCE($9::timestamptz,now()),$10::timestamptz)`,
          [UUID.test(item.id) ? item.id : null, identity.userId, identity.tenantId,
           item.text, item.category || null, item.tags || [], item.pinned === true,
           item.createdAt || null, item.updatedAt || null, item.expiresAt || null],
        );
      }
      const saved = await client.query(
        `SELECT id::text AS id, content AS text, category, tags, pinned,
          created_at AS "createdAt", updated_at AS "updatedAt", expires_at AS "expiresAt"
         FROM orion_user_memories WHERE user_id=$1::uuid AND tenant_id=$2
         ORDER BY pinned DESC, updated_at DESC LIMIT $3`,
        [identity.userId, identity.tenantId, MAX_MEMORY_ITEMS],
      );
      return { enabled: true, memories: normalizeMemories(saved.rows) };
    });
  }
  return Object.freeze({ getSyncState, listMemories, setSyncAndReplace });
}
