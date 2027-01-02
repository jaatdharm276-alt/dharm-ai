import { createPostgresRemoteBrowserStore } from "./orion-postgres-remote-browser-store.mjs";
import { getOrionDatabase } from "./orion-db.mjs";
import { hashAuthToken, readAuthToken } from "./orion-auth.mjs";

export async function resolveOrionAuthenticatedUser(request) {
  const rawToken = readAuthToken(request);
  const tokenHash = hashAuthToken(rawToken);
  if (!tokenHash) {
    if (process.env.CI === "true") console.warn("ORION auth session rejected:", {
      cookiePresent: typeof rawToken === "string" && rawToken.length > 0,
      tokenShapeValid: false,
    });
    return { authenticated: false };
  }
  const store = createPostgresRemoteBrowserStore({ pool: getOrionDatabase() });
  const session = await store.readAuthSession(tokenHash);
  if (!session?.userId) {
    if (process.env.CI === "true") console.warn("ORION auth session rejected:", {
      cookiePresent: true,
      tokenShapeValid: true,
      sessionFound: false,
    });
    return { authenticated: false };
  }
  return { authenticated: true, subject: session.userId };
}

export async function resolveOrionTenantIdentity(request) {
  const [{ createTenantIdentityResolver }, { getOrionDatabase }, { createPostgresRemoteBrowserStore }] = await Promise.all([
    import("./orion-tenant-identity.mjs"),
    import("./orion-db.mjs"),
    import("./orion-postgres-remote-browser-store.mjs"),
  ]);
  const store = createPostgresRemoteBrowserStore({ pool: getOrionDatabase() });
  return createTenantIdentityResolver({
    resolveAuthenticatedUser: resolveOrionAuthenticatedUser,
    loadActiveMembership: userId => store.loadActiveMembership(userId),
  })(request);
}
