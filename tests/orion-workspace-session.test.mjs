import test from "node:test";
import assert from "node:assert/strict";
import { createWorkspaceSessionCookie, verifyWorkspaceSession, hasSameOrigin, workspacePrefix } from "../lib/orion-workspace-session.mjs";
test("workspace cookie is signed, scoped and expires", () => {
  process.env.BLOB_READ_WRITE_TOKEN = "test-token-for-workspace-cookie-signing-only";
  const now = 1_800_000_000_000;
  const request = new Request("https://orion.example/api/workspace/files");
  const cookie = createWorkspaceSessionCookie(request, now);
  const value = cookie.split(";")[0];
  const check = new Request("https://orion.example/api/workspace/files", { headers: { cookie: value } });
  const session = verifyWorkspaceSession(check, now);
  assert.ok(session?.id);
  assert.equal(workspacePrefix(session.id), "orion-workspace/" + session.id + "/");
  assert.equal(verifyWorkspaceSession(check, now + 31 * 24 * 60 * 60 * 1000), null);
  const tampered = new Request("https://orion.example/api/workspace/files", { headers: { cookie: value.replace(/.$/, "x") } });
  assert.equal(verifyWorkspaceSession(tampered, now), null);
});
test("workspace cookie refuses missing signing secret", () => {
  delete process.env.BLOB_READ_WRITE_TOKEN;
  const request = new Request("https://orion.example/api/workspace/files");
  assert.throws(() => createWorkspaceSessionCookie(request), /not configured/);
});
test("workspace mutation requires same origin", () => {
  assert.equal(hasSameOrigin(new Request("https://orion.examp¶»§q«^