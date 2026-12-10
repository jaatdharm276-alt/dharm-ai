import test from "node:test";
import assert from "node:assert/strict";
import {
  validateBrowserUrl, validateBrowserRedirect, authorizeBrowserAction,
  validateWorkspacePath, validateWorkspaceFile, authorizeWorkspaceAction,
} from "../lib/orion-browser-file-guardrails.mjs";

test("browser URL policy allows public HTTP(S) and strips fragments", () => {
  assert.deepEqual(validateBrowserUrl("https://example.com/page#private"), {
    allowed: true, url: "https://example.com/page", origin: "https://example.com",
  });
  assert.equal(validateBrowserUrl("http://example.com").allowed, true);
});

test("browser URL policy blocks local, private, credential and unusual-port targets", () => {
  for (const url of [
    "file:///etc/passwd", "http://localhost", "http://127.0.0.1",
    "http://10.0.0.8", "http://169.254.169.254/latest/meta-data",
    "http://192.168.1.2", "http://[::1]", "http://user:pass@example.com",
    "https://example.com:8443", "http://service.internal", "http://api.localhost.",
    "http://192.88.99.1", "http://[ff02::1]", "http://[2001:db8::1]",
  ]) assert.equal(validateBrowserUrl(url).allowed, false, url);
});

test("redirects cannot silently cross origins", () => {
  assert.equal(validateBrowserRedirect("https://example.com/a", "https://example.com/b").allowed, true);
  assert.equal(validateBrowserRedirect("https://example.com/a", "https://evil.example/b").allowed, false);
});

test("browser actions are scoped and require approval for interaction", () => {
  const targetUrl = "https://example.com";
  assert.equal(authorizeBrowserAction({ action: "extract_text", targetUrl }).allowed, true);
  assert.equal(authorizeBrowserAction({ action: "click", targetUrl }).allowed, false);
  assert.equal(authorizeBrowserAction({ action: "click", targetUrl, userApproved: true }).allowed, true);
  assert.equal(authorizeBrowserAction({ action: "type", targetUrl, userApproved: true, approvedOrigin: "https://other.example" }).allowed, false);
  assert.equal(authorizeBrowserAction({ action: "navigate", targetUrl, authenticated: true }).allowed, false);
  assert.equal(authorizeBrowserAction({ action: "shell", targetUrl }).allowed, false);
});

test("workspace paths reject traversal, absolute paths and hidden files", () => {
  for (const path of ["../escape.txt", "a/../../b.txt", "/etc/passwd", "C:\\temp\\x.txt", ".env", "folder/.hidden"]) {
    assert.equal(validateWorkspacePath(path).allowed, false, path);
  }
  assert.equal(validateWorkspacePath("reports/summary.md").allowed, true);
  assert.equal(validateWorkspacePath("reports/credentials.txt").allowed, false);
  for (const path of ["reports/name:stream.txt", "reports/trailing. ", "reports/control" + String.fromCharCode(0) + ".txt", "reports/" + "a".repeat(121) + ".txt"]) {
    assert.equal(validateWorkspacePath(path).allowed, false, path);
  }
});

test("workspace file policy enforces allowlisted MIME, matching extension and size", () => {
  assert.equal(validateWorkspaceFile({ path: "notes.txt", mimeType: "text/plain", sizeBytes: 100 }).allowed, true);
  assert.equal(validateWorkspaceFile({ path: "notes.txt", mimeType: "application/octet-stream", sizeBytes: 100 }).allowed, false);
  assert.equal(validateWorkspaceFile({ path: "notes.txt", mimeType: "text/plain", sizeBytes: 11, maxBytes: 10 }).allowed, false);
  assert.equal(validateWorkspaceFile({ path: "payload.exe", mimeType: "application/octet-stream", sizeBytes: 10 }).allowed, false);
  assert.equal(validateWorkspaceFile({ path: "notes.txt", mimeType: " TEXT/PLAIN ", sizeBytes: 10 }).allowed, true);
  assert.equal(validateWorkspaceFile({ path: "notes.txt", mimeType: "text/plain", sizeBytes: 10, maxBytes: Infinity }).allowed, false);
  assert.equal(validateWorkspaceFile({ path: "notes.txt", mimeType: "text/plain", sizeBytes: 10, maxBytes: 11 * 1024 * 1024 }).allowed, false);
});

test("workspace access is isolated by user and workspace and permission level", () => {
  const base = { ownerId: "user-a", requesterId: "user-a", workspaceId: "run-1", expectedWorkspaceId: "run-1" };
  assert.equal(authorizeWorkspaceAction({ ...base, action: "read", permission: "read" }).allowed, true);
  assert.equal(authorizeWorkspaceAction({ ...base, action: "edit", permission: "read" }).allowed, false);
  assert.equal(authorizeWorkspaceAction({ ...base, action: "delete", permission: "write" }).allowed, false);
  assert.equal(authorizeWorkspaceAction({ ...base, requesterId: "user-b", action: "read", permission: "read" }).allowed, false);
  assert.equal(authorizeWorkspaceAction({ ...base, expectedWorkspaceId: "run-2", action: "read", permission: "read" }).allowed, false);
});
