import { resolveOrionTenantIdentity } from "./orion-auth-identity.mjs";
import { getOrionDatabase } from "./orion-db.mjs";
import { createPostgresMemoryStore } from "./orion-postgres-memory-store.mjs";
import { selectRelevantMemories } from "./orion-memory.mjs";

/**
 * Prefer account memory only after the authenticated user has explicitly opted
 * into cloud sync. Otherwise retain the existing local-browser memory behavior.
 * Request body identity fields are never consulted.
 */
export async function resolveRequestMemories(request, localMemories, query, identityOverride) {
  const local = selectRelevantMemories(localMemories, query);
  try {
    const identity = identityOverride === undefined
      ? await resolveOrionTenantIdentity(request)
      : identityOverride;
    if (!identity?.ok) return local;
    const store = createPostgresMemoryStore({ pool: getOrionDatabase() });
    const preference = await store.getSyncState(identity);
    if (preference.enabled !== true) return local;
    return selectRelevantMemories(await store.listMemories(identity), query);
  } catch {
    // A missing/unprovisioned database must not break ordinary local-memory chat.
    return local;
  }
}
