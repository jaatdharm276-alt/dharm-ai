import test from "node:test";
import assert from "node:assert/strict";
import {
  createWorkspaceSessionCookie,
  verifyWorkspaceSession,
  hasSameOrigin,
  workspacePrefix,
} from "../lib/orion-workspace-session.mjs";

test("workspace cookie is signed, scoped and expires", () => {
  process.env.BLOB_READ_WRITE_TOKEN = "test-token-for-workspace-cookie-signing-only";
  const now = 1_800_000_000_000;
  const request = new Request("https://orion.example/api/workspace/files");
  const cookie = createWorkspaceSessionCookie(request, now);
  assert.match(cookie, /^orion_workspace_session=.*; Path=\/; HttpOnly; SameSite=Strict; Max-Age=2592000; Secure$/);
  const value = cookie.split(";")[0];
  const check = new Request(request.url, { headers: { cookie: value } });
  const session = verifyWorkspaceSession(check, now);
  assert.ok(session?.id);
  assert.equal(workspacePrefix(session.id), "orion-workspaces/" + session.id + "/");
  assert.equal(verifyWorkspaceSession(check, now + 31 * 24 * 60 * 60 * 1000), null);
  const tampered = new Request(request.url, { headers: { cookie: value.replace(/.$/, "x") } });
  assert.equal(verifyWorkspaceSession(tampered, now), null);
});

test("workspace cookie refuses a missing signing secret", () => {
  const previous = process.env.BLOB_READ_WRITE_TOKEN;
  delete process.env.BLOB_READ_WRITE_TOKEN;
  const request = new Request("https://orion.example/api/workspace/files");
  assert.throws(() => createWorkspaceSessionCookie(request), /not configured/);
  if (previous) process.env.BLOB_READ_WRITE_TOKEN = previous;
});

test("workspace mutation requires an exact same-origin Origin header", () => {
  assert.equal(hasSameOrigin(new Request("https://orion.example/api/workspace/files", {
    method: "POST", headers: { origin: "https://orion.example" },
  })), true);
  assert.equal(hasSameOrigin(new Request("https://orion.example/api/workspace/files", {
    method: "POST", headers: { origin: "https://evil.example" },
  })), false);
  assert.equal(hasSameOrigin(new Request("https://orion.example/api/workspace/files", {
    method: "POST",
  })), false);
});
