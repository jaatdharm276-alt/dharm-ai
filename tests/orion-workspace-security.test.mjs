import test from "node:test";
import assert from "node:assert/strict";
import { cleanWorkspaceFilename, isWorkspacePath, validateWorkspaceUpload, MAX_WORKSPACE_FILES, MAX_WORKSPACE_TOTAL_BYTES } from "../lib/orion-workspace-security.mjs";

const id = "123e4567-e89b-42d3-a456-426614174000";
test("workspace paths require the exact session prefix and generated UUID filename", () => {
  assert.equal(isWorkspacePath("orion-workspaces/" + id + "/" + id + "-notes.txt", id), true);
  assert.equal(isWorkspacePath("orion-workspaces/other/" + id + "-notes.txt", id), false);
  assert.equal(isWorkspacePath("orion-workspaces/" + id + "/../secret.txt", id), false);
  assert.equal(isWorkspacePath("orion-workspaces/" + id + "/not-a-uuid-notes.txt", id), false);
});
test("workspace filenames reject traversal, hidden and control-character names", () => {
  for (const name of ["../secret.txt", ".env", "a/b.txt", "a\\\\b.txt", "bad\nname.txt", ".."]) assert.equal(cleanWorkspaceFilename(name), null);
  assert.equal(cleanWorkspaceFilename("my notes.txt"), "my notes.txt");
});
test("JSON uploads require valid UTF-8 JSON and matching MIME", () => {
  assert.equal(validateWorkspaceUpload({name:"data.json",type:"application/json",bytes:Buffer.from('{"ok":true}')}).ok, true);
  assert.equal(validateWorkspaceUpload({name:"data.json",type:"application/json",bytes:Buffer.from("{broken")}).ok, false);
  assert.equal(validateWorkspaceUpload({name:"data.json",type:"text/plain",bytes:Buffer.from("{}")}).status, 415);
});
test("binary uploads require matching file signatures", () => {
  assert.equal(validateWorkspaceUpload({name:"file.pdf",type:"application/pdf",bytes:Buffer.from("%PDF-1.7")}).ok, true);
  assert.equal(validateWorkspaceUpload({name:"fake.pdf",type:"application/pdf",bytes:Buffer.from("not a pdf")}).status, 415);
});
test("workspace quotas are finite and explicit", () => {
  assert.equal(MAX_WORKSPACE_FILES, 100);
  assert.equal(MAX_WORKSPACE_TOTAL_BYTES, 50 * 1024 * 1024);
});
