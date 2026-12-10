import { createPostgresRemoteBrowserStore } from "./orion-postgres-remote-browser-store.mjs";
import { getOrionDatabase } from "./orion-db.mjs";
import { hashAuthToken, readAuthToken } from "./orion-auth.mjs";

export async function resolveOrionAuthenticatedUser(request) {
  const tokenHash = hashAuthToken(readAuthToken(request));
  if (!tokenHash) return { authenticated: false };
  const store = createPostgresRemoteBrowserStore({ pool: getOrionDatabase() });
  const session = await store.readAuthSession(tokenHash);
  if (!session?.userId) return { authenticated: false };
  return { authenticated: true, subject: session.userId };
}
