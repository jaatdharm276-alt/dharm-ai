import assert from "node:assert/strict";

const suppliedUrl = String(process.env.ORION_WORKSPACE_URL || "");
if (!suppliedUrl) throw new Error("ORION_WORKSPACE_URL is required.");
const base = new URL(suppliedUrl).origin;
const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET || "";
const origin = new URL(base).origin;
const commonHeaders = bypass ? { "x-vercel-protection-bypass": bypass } : {};

async function request(path, options = {}, cookie = "") {
  const headers = new Headers({ ...commonHeaders, ...(options.headers || {}) });
  if (cookie) headers.set("cookie", cookie);
  const response = await fetch(base + path, { ...options, headers, redirect: "manual" });
  return response;
}
async function createSession() {
  let response;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      response = await request("/api/workspace/files");
      if (response.status === 200) break;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  assert.equal(response?.status, 200, "session list endpoint must return HTTP 200 after deployment becomes ready");
  const setCookie = response.headers.get("set-cookie") || "";
  const cookie = setCookie.split(";")[0];
  assert.match(cookie, /^orion_workspace_session=/, "session cookie must be issued");
  return cookie;
}

const sessionA = await createSession();
const sessionB = await createSession();
const sample = JSON.stringify({ orionWorkspaceE2E: true, createdAt: new Date().toISOString() });
const form = new FormData();
form.append("file", new Blob([sample], { type: "application/json" }), "orion-e2e.json");
const upload = await request("/api/workspace/files", {
  method: "POST",
  headers: { origin, "x-vercel-protection-bypass": bypass },
  body: form,
}, sessionA);
assert.equal(upload.status, 201, "private Blob upload must succeed");
const uploaded = await upload.json();
const pathname = uploaded?.file?.pathname;
assert.equal(typeof pathname, "string", "upload must return a storage path");

const listA = await request("/api/workspace/files", {}, sessionA);
assert.equal(listA.status, 200);
const filesA = await listA.json();
assert.ok(filesA.files.some((file) => file.pathname === pathname), "owner must see uploaded file");

const downloadA = await request("/api/workspace/files/download?pathname=" + encodeURIComponent(pathname), {}, sessionA);
assert.equal(downloadA.status, 200, "owner download must succeed");
assert.equal(await downloadA.text(), sample, "downloaded bytes must match upload");

const listB = await request("/api/workspace/files", {}, sessionB);
assert.equal(listB.status, 200);
const filesB = await listB.json();
assert.ok(!filesB.files.some((file) => file.pathname === pathname), "second session must not list owner's file");

const downloadB = await request("/api/workspace/files/download?pathname=" + encodeURIComponent(pathname), {}, sessionB);
assert.equal(downloadB.status, 404, "second session must not download owner's file");

const deleteB = await request("/api/workspace/files", {
  method: "DELETE",
  headers: { origin, "content-type": "application/json" },
  body: JSON.stringify({ pathname }),
}, sessionB);
assert.equal(deleteB.status, 404, "second session must not delete owner's file");

const deleteA = await request("/api/workspace/files", {
  method: "DELETE",
  headers: { origin, "content-type": "application/json" },
  body: JSON.stringify({ pathname }),
}, sessionA);
assert.equal(deleteA.status, 200, "owner delete must succeed");

const finalListA = await request("/api/workspace/files", {}, sessionA);
const finalFilesA = await finalListA.json();
assert.ok(!finalFilesA.files.some((file) => file.pathname === pathname), "deleted file must disappear");

console.log("ORION Cloud Files E2E PASS: upload/list/download/isolation/delete verified.");
