import assert from "node:assert/strict";

const suppliedUrl = String(process.env.ORION_WORKSPACE_URL || "");
if (!suppliedUrl) throw new Error("ORION_WORKSPACE_URL is required.");
const parsedBase = new URL(suppliedUrl);
if (parsedBase.protocol !== "https:" && !(parsedBase.protocol === "http:" && ["127.0.0.1", "localhost"].includes(parsedBase.hostname))) throw new Error("ORION_WORKSPACE_URL must use HTTPS or loopback HTTP for local CI only.");
const base = parsedBase.origin;
const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET || "";
const origin = base;
const commonHeaders = bypass ? { "x-vercel-protection-bypass": bypass } : {};

async function request(path, options = {}, cookie = "") {
  const headers = new Headers({ ...commonHeaders, ...(options.headers || {}) });
  if (cookie) headers.set("cookie", cookie);
  return fetch(base + path, { ...options, headers, redirect: "manual" });
}

async function createSession() {
  let response;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      response = await request("/api/workspace/files");
      if (response.status === 200) break;
      if (response.status >= 400 && response.status !== 503) {
        throw new Error("Workspace session endpoint returned HTTP " + response.status + ".");
      }
    } catch (error) {
      if (/returned HTTP/.test(String(error?.message))) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  assert.equal(response?.status, 200, "session list endpoint must return HTTP 200 after deployment becomes ready");
  const setCookie = response.headers.get("set-cookie") || "";
  const cookie = setCookie.split(";")[0];
  assert.match(cookie, /^orion_workspace_session=/, "session cookie must be issued");
  return cookie;
}

const dharmWorkspacePage = await request("/dharm/workspace");
assert.equal(dharmWorkspacePage.status, 200, "DHARM workspace page must return HTTP 200");
const dharmWorkspaceHtml = await dharmWorkspacePage.text();
assert.match(dharmWorkspaceHtml, /DHARM AI Workspace/, "workspace must use DHARM branding");
assert.doesNotMatch(dharmWorkspaceHtml, /ORION AI/, "DHARM workspace must not leak ORION branding");

const sessionA = await createSession();
const sessionB = await createSession();
const sample = JSON.stringify({ orionWorkspaceE2E: true, createdAt: new Date().toISOString() });
let pathname = "";
let ownerDeletePassed = false;

try {
  const form = new FormData();
  form.append("file", new Blob([sample], { type: "application/json" }), "orion-e2e.json");
  const upload = await request("/api/workspace/files", {
    method: "POST",
    headers: { origin },
    body: form,
  }, sessionA);
  if (upload.status !== 201) {
    throw new Error("Private Blob upload must succeed; received HTTP " + upload.status + ": " + await upload.text());
  }
  const uploaded = await upload.json();
  pathname = uploaded?.file?.pathname || "";
  assert.ok(pathname, "upload must return a storage path");

  const listA = await request("/api/workspace/files", {}, sessionA);
  assert.equal(listA.status, 200);
  const filesA = await listA.json();
  assert.ok(filesA.files.some((file) => file.pathname === pathname), "owner must see uploaded file");

  const noSessionDownload = await request("/api/workspace/files/download?pathname=" + encodeURIComponent(pathname));
  assert.equal(noSessionDownload.status, 401, "download must require a valid session");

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

  const malformedDelete = await request("/api/workspace/files", {
    method: "DELETE",
    headers: { origin, "content-type": "application/json" },
    body: "{",
  }, sessionA);
  assert.equal(malformedDelete.status, 400, "malformed delete JSON must return HTTP 400");

  const deleteA = await request("/api/workspace/files", {
    method: "DELETE",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ pathname }),
  }, sessionA);
  assert.equal(deleteA.status, 200, "owner delete must succeed");
  ownerDeletePassed = true;

  const finalListA = await request("/api/workspace/files", {}, sessionA);
  assert.equal(finalListA.status, 200);
  const finalFilesA = await finalListA.json();
  assert.ok(!finalFilesA.files.some((file) => file.pathname === pathname), "deleted file must disappear");

  console.log("ORION Cloud Files E2E PASS: upload/list/download/session-isolation/malformed-delete/delete verified.");
} finally {
  if (pathname && !ownerDeletePassed) {
    await request("/api/workspace/files", {
      method: "DELETE",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ pathname }),
    }, sessionA).catch(() => {});
  }
}
