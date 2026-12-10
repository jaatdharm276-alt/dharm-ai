import test from "node:test";
import assert from "node:assert/strict";
import { validateWorkspaceBrowserUrl, validateWorkspaceUpload } from "../lib/orion-workspace-client-policy.mjs";

test("browser URL policy accepts public HTTP(S) and normalizes bare domains", () => {
  assert.equal(validateWorkspaceBrowserUrl("example.com").url, "https://example.com/");
  assert.equal(validateWorkspaceBrowserUrl("https://example.com/a#x").url, "https://example.com/a");
});
test("browser URL policy blocks local/private and unsafe URL forms", () => {
  for (const url of ["file:///etc/passwd", "http://localhost", "http://127.0.0.1", "http://10.0.0.1", "http://192.168.1.2", "http://169.254.169.254", "http://service.internal", "https://localhost.", "https://localhost..", "https://127.0.0.1.", "https://127.0.0.1..", "https://metadata.google.internal.", "http://user:pass@example.com", "https://example.com:8443", "http://[::1]"]) {
    assert.equal(validateWorkspaceBrowserUrl(url).allowed, false, url);
  }
});
test("workspace upload policy accepts supported files under 10 MiB", () => {
  assert.equal(validateWorkspaceUpload({ name: "notes.txt", type: "text/plain", size: 100 }).allowed, true);
  assert.equal(validateWorkspaceUpload({ name: "sheet.xlsx", type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", size: 100 }).allowed, true);
});
test("workspace upload policy rejects mismatched, secret, executable and oversized files", () => {
  for (const file of [
    { name: "notes.txt", type: "application/octet-stream", size: 100 },
    { name: ".env", type: "text/plain", size: 100 },
    { name: "credentials.txt", type: "text/plain", size: 100 },
    { name: "payload.exe", type: "application/octet-stream", size: 100 },
    { name: "large.pdf", type: "application/pdf", size: 10 * 1024 * 1024 + 1 },
  ]) assert.equal(validateWorkspaceUpload(file).allowed, false, file.name);
});
