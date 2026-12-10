import http from "node:http";
import net from "node:net";
import { lookup } from "node:dns/promises";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import chromium from "@sparticuz/chromium";
import { chromium as playwrightChromium } from "playwright-core";
import {
  isBlockedRemoteIp,
  validateRemoteBrowserUrl,
  validateRemoteBrowserRedirect,
  validateRemoteWorkspaceFile,
  hasAllowedFileSignature,
  REMOTE_WORKSPACE_LIMITS,
} from "./orion-remote-browser-policy.mjs";

const PORT = Number(process.env.ORION_WORKER_PORT || 3000);
const PROXY_PORT = 3128;
const WORKSPACE = process.env.ORION_BROWSER_WORKSPACE || "/vercel/orion-browser-workspace";
const FILES_DIR = path.join(WORKSPACE, "files");
const UPLOADS_DIR = path.join(WORKSPACE, ".uploads");
const MAX_JSON_BYTES = 2 * 1024 * 1024;
const MAX_CHUNK_BYTES = 1024 * 1024;
const MAX_TEXT_CHARS = 12000;
const ALLOWED_KEYS = new Set(["Enter", "Tab", "Escape", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Space", "Backspace", "Delete", "Home", "End", "PageDown", "PageUp"]);
const MIME_BY_EXTENSION = new Map([
  [".txt", "text/plain"], [".md", "text/markdown"], [".json", "application/json"],
  [".csv", "text/csv"], [".pdf", "application/pdf"], [".png", "image/png"],
  [".jpg", "image/jpeg"], [".jpeg", "image/jpeg"], [".webp", "image/webp"],
  [".docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  [".xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
]);
const uploads = new Map();
const downloads = new Map();
let browser;
let context;
let proxyServer;
let actionQueue = Promise.resolve();
let pages = [];
let activeTabId = null;
let nextTabId = 1;
let pendingRedirect = null;
let shuttingDown = false;

function safeError(error) {
  const message = String(error?.message || "Browser operation failed.");
  return message.replace(/Bearer\s+[^\s]+/gi, "Bearer [redacted]").slice(0, 400);
}

function timingSafeEqualText(left, right) {
  const a = Buffer.from(String(left || ""));
  const b = Buffer.from(String(right || ""));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function validHost(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host || host.length > 253 || host === "metadata.google" || host === "metadata.google.internal") return false;
  if (/(?:^|\.)(?:localhost|local|internal|test|invalid|example|home\.arpa)$/.test(host)) return false;
  if (net.isIP(host) === 6) return false;
  if (net.isIP(host) === 4) return !isBlockedRemoteIp(host);
  return /^[a-z0-9.-]+$/.test(host) && !host.startsWith(".") && !host.includes("..");
}

async function resolvePublicIPv4(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!validHost(host)) throw new Error("The destination host is not a permitted public address.");
  if (net.isIP(host) === 4) return host;
  const addresses = await lookup(host, { all: true, family: 4, verbatim: true });
  if (!addresses.length || addresses.some(item => item.family !== 4 || isBlockedRemoteIp(item.address))) {
    throw new Error("DNS returned no public IPv4 address or included a private/reserved address.");
  }
  // Use the already-validated address for the actual socket. No second DNS lookup is performed.
  return addresses[0].address;
}

function isAllowedProxyPort(port) {
  return Number(port) === 80 || Number(port) === 443;
}

function startSafeProxy() {
  return new Promise((resolve, reject) => {
    const proxy = http.createServer(async (request, response) => {
      let target;
      try {
        target = new URL(request.url);
        if (target.protocol !== "http:" || !isAllowedProxyPort(target.port || 80) || target.username || target.password) {
          response.writeHead(403, { "content-type": "text/plain", "connection": "close" });
          response.end("Blocked by ORION outbound network policy.");
          return;
        }
        const ip = await resolvePublicIPv4(target.hostname);
        const headers = { ...request.headers, host: target.host, connection: "close" };
        delete headers["proxy-connection"];
        delete headers["proxy-authorization"];
        const upstream = http.request({
          hostname: ip,
          family: 4,
          port: Number(target.port || 80),
          method: request.method,
          path: target.pathname + target.search,
          headers,
          agent: false,
          timeout: 20000,
        }, upstreamResponse => {
          response.writeHead(upstreamResponse.statusCode || 502, upstreamResponse.headers);
          upstreamResponse.pipe(response);
        });
        upstream.on("timeout", () => upstream.destroy(new Error("Upstream request timed out.")));
        upstream.on("error", () => {
          if (!response.headersSent) response.writeHead(502, { "content-type": "text/plain", "connection": "close" });
          response.end("The public website could not be reached.");
        });
        request.pipe(upstream);
      } catch {
        if (!response.headersSent) response.writeHead(403, { "content-type": "text/plain", "connection": "close" });
        response.end("Blocked by ORION outbound network policy.");
      }
    });

    proxy.on("connect", async (request, client, head) => {
      let upstream;
      try {
        const target = new URL("http://" + request.url);
        const port = Number(target.port || 80);
        if (!isAllowedProxyPort(port) || target.username || target.password) throw new Error("Blocked destination port.");
        const ip = await resolvePublicIPv4(target.hostname);
        upstream = net.connect({ host: ip, family: 4, port });
        upstream.setTimeout(30000);
        upstream.once("connect", () => {
          client.write("HTTP/1.1 200 Connection Established\r\nProxy-Agent: ORION-Safe-Proxy\r\n\r\n");
          if (head?.length) upstream.write(head);
          client.pipe(upstream);
          upstream.pipe(client);
        });
        upstream.on("timeout", () => upstream.destroy(new Error("Tunnel timed out.")));
        upstream.on("error", () => client.destroy());
        client.on("error", () => upstream.destroy());
        client.on("close", () => upstream.destroy());
      } catch {
        client.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
        upstream?.destroy();
      }
    });
    proxy.on("clientError", (_error, socket) => socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n"));
    proxy.listen(PROXY_PORT, "127.0.0.1", () => resolve(proxy));
    proxy.once("error", reject);
  });
}

function getOpenPages() {
  pages = pages.filter(entry => !entry.page.isClosed());
  if (!pages.some(entry => entry.id === activeTabId)) activeTabId = pages[0]?.id ?? null;
  return pages;
}

function activePage() {
  getOpenPages();
  const entry = pages.find(item => item.id === activeTabId) || pages[0];
  if (!entry) throw new Error("No browser tab is open.");
  activeTabId = entry.id;
  return entry.page;
}

async function registerPage(page, id = nextTabId++) {
  const entry = { id, page };
  pages.push(entry);
  page.setDefaultTimeout(10000);
  page.setDefaultNavigationTimeout(25000);
  await page.route("**/*", async route => {
    const request = route.request();
    const address = request.url();
    if (address === "about:blank") return route.continue();
    const checked = validateRemoteBrowserUrl(address);
    if (!checked.allowed) return route.abort("blockedbyclient");
    try {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame() && request.redirectedFrom()) {
        const decision = validateRemoteBrowserRedirect(request.redirectedFrom().url(), checked.url);
        if (!decision.allowed && decision.redirectUrl) {
          pendingRedirect = { url: decision.redirectUrl, from: request.redirectedFrom().url() };
          return route.abort("blockedbyclient");
        }
      }
    } catch {
      // A detached frame is aborted by the browser itself; do not turn it into a wider request.
    }
    return route.continue();
  });
  page.on("close", () => {
    pages = pages.filter(item => item.id !== id);
    if (activeTabId === id) activeTabId = pages[0]?.id ?? null;
  });
  page.on("popup", popup => {
    if (getOpenPages().length >= REMOTE_WORKSPACE_LIMITS.maxTabs) return popup.close().catch(() => {});
    registerPage(popup).catch(() => popup.close().catch(() => {}));
  });
  if (activeTabId === null) activeTabId = id;
  return entry;
}

async function ensureBrowser() {
  if (browser && browser.isConnected() && context) return;
  if (!proxyServer || !proxyServer.listening) proxyServer = await startSafeProxy();
  const extraArgs = [
    "--proxy-server=http://127.0.0.1:3128",
    "--proxy-bypass-list=<-loopback>",
    "--disable-quic",
    "--force-webrtc-ip-handling-policy=disable_non_proxied_udp",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1",
  ];
  const args = [...chromium.args.filter(arg => !String(arg).startsWith("--no-proxy-server")), ...extraArgs];
  browser = await playwrightChromium.launch({
    args,
    executablePath: await chromium.executablePath(),
    headless: true,
  });
  context = await browser.newContext({
    viewport: { width: 1360, height: 900 },
    acceptDownloads: true,
    ignoreHTTPSErrors: false,
  });
  const page = await context.newPage();
  await registerPage(page);
  // The browser profile is intentionally memory-only. Cookies and login state disappear when the sandbox session stops.
  browser.on("disconnected", () => {
    browser = null;
    context = null;
    pages = [];
    activeTabId = null;
  });
  proxy.on("close", () => {});
}

function tabSummary() {
  return getOpenPages().map(({ id, page }) => ({ id, url: page.url(), active: id === activeTabId }));
}

async function screenshotData(page = activePage()) {
  const image = await page.screenshot({ type: "jpeg", quality: 68, animations: "disabled", timeout: 12000 });
  return "data:image/jpeg;base64," + image.toString("base64");
}

async function pageState(includeText = false) {
  const page = activePage();
  let title = "";
  let text = "";
  try { title = await page.title(); } catch {}
  if (includeText) {
    try { text = (await page.locator("body").innerText({ timeout: 5000 })).slice(0, MAX_TEXT_CHARS); } catch {}
  }
  return {
    url: page.url(),
    title,
    screenshot: await screenshotData(page).catch(() => null),
    tabs: tabSummary(),
    pendingRedirect,
    text,
    viewport: { width: 1360, height: 900 },
  };
}

function safeName(name) {
  const value = String(name || "").trim();
  if (!value || value.length > 128 || value.startsWith(".") || /[\\/\u0000-\u001f\u007f:]/.test(value) ||
      value.includes("..") || /secret|credential|private[-_]?key|^\.env/i.test(value)) {
    throw new Error("The file name is not allowed.");
  }
  return value;
}

function getMimeFromName(name) {
  return MIME_BY_EXTENSION.get(path.extname(name).toLowerCase()) || "";
}

async function listFiles() {
  await fs.mkdir(FILES_DIR, { recursive: true });
  const names = await fs.readdir(FILES_DIR);
  const files = [];
  for (const name of names) {
    if (name.startsWith(".")) continue;
    const fullPath = path.join(FILES_DIR, name);
    const stat = await fs.stat(fullPath).catch(() => null);
    if (stat?.isFile()) files.push({ name, mimeType: getMimeFromName(name), sizeBytes: stat.size, updatedAt: stat.mtimeMs });
  }
  return files.sort((a, b) => b.updatedAt - a.updatedAt);
}

async function workspaceUsage() {
  const files = await listFiles();
  return { files, bytes: files.reduce((sum, file) => sum + file.sizeBytes, 0) };
}

function assertApproved(body) {
  if (body.approved !== true) throw new Error("This action needs your explicit approval.");
}

function assertFileSignature(buffer, name, mime) {
  const metadata = validateRemoteWorkspaceFile({ name, mimeType: mime, sizeBytes: buffer.length });
  if (!metadata.allowed) throw new Error(metadata.reason);
  if (!hasAllowedFileSignature(buffer, metadata.extension)) throw new Error("File contents do not match the declared file type.");
  return metadata;
}

async function createUniqueFilePath(name) {
  const safe = safeName(name);
  const extension = path.extname(safe);
  const base = safe.slice(0, -extension.length);
  let candidate = safe;
  let counter = 1;
  while (await fs.access(path.join(FILES_DIR, candidate)).then(() => true).catch(() => false)) {
    candidate = base + " (" + counter++ + ")" + extension;
    if (counter > 100) throw new Error("Too many files with the same name.");
  }
  return { name: candidate, path: path.join(FILES_DIR, candidate) };
}

async function finishUpload(uploadId) {
  const upload = uploads.get(uploadId);
  if (!upload) throw new Error("Upload session expired. Please start the upload again.");
  const data = await fs.readFile(upload.path);
  if (data.length !== upload.sizeBytes) throw new Error("Uploaded file is incomplete.");
  const checked = assertFileSignature(data, upload.name, upload.mimeType);
  const usage = await workspaceUsage();
  if (usage.files.length >= REMOTE_WORKSPACE_LIMITS.maxFiles || usage.bytes + data.length > REMOTE_WORKSPACE_LIMITS.maxWorkspaceBytes) {
    throw new Error("Workspace capacity reached. Delete an older file before adding another.");
  }
  const target = await createUniqueFilePath(checked.name);
  await fs.rename(upload.path, target.path);
  uploads.delete(uploadId);
  return { name: target.name, mimeType: checked.mimeType, sizeBytes: data.length };
}

async function runAction(body) {
  const action = String(body.action || "");
  if (action === "status" || action === "start") {
    await ensureBrowser();
    return pageState(false);
  }
  await ensureBrowser();

  if (action === "navigate") {
    const checked = validateRemoteBrowserUrl(body.url);
    if (!checked.allowed) throw new Error(checked.reason);
    pendingRedirect = null;
    const page = activePage();
    try { await page.goto(checked.url, { waitUntil: "domcontentloaded", timeout: 25000 }); }
    catch (error) {
      if (!pendingRedirect) throw error;
    }
    return pageState(false);
  }
  if (action === "continueRedirect") {
    const target = pendingRedirect?.url;
    if (!target) throw new Error("There is no pending cross-site redirect.");
    const checked = validateRemoteBrowserUrl(target);
    if (!checked.allowed) throw new Error(checked.reason);
    pendingRedirect = null;
    try { await activePage().goto(checked.url, { waitUntil: "domcontentloaded", timeout: 25000 }); } catch {}
    return pageState(false);
  }
  if (action === "back") { await activePage().goBack({ waitUntil: "domcontentloaded", timeout: 20000 }).catch(() => {}); return pageState(false); }
  if (action === "forward") { await activePage().goForward({ waitUntil: "domcontentloaded", timeout: 20000 }).catch(() => {}); return pageState(false); }
  if (action === "reload") { await activePage().reload({ waitUntil: "domcontentloaded", timeout: 20000 }).catch(() => {}); return pageState(false); }
  if (action === "newTab") {
    if (getOpenPages().length >= REMOTE_WORKSPACE_LIMITS.maxTabs) throw new Error("You have reached the 8-tab limit.");
    const page = await context.newPage();
    await registerPage(page);
    return pageState(false);
  }
  if (action === "switchTab") {
    const id = Number(body.tabId);
    if (!pages.some(item => item.id === id && !item.page.isClosed())) throw new Error("That tab is no longer open.");
    activeTabId = id;
    return pageState(false);
  }
  if (action === "closeTab") {
    const page = activePage();
    if (getOpenPages().length <= 1) throw new Error("Keep at least one browser tab open.");
    await page.close();
    return pageState(false);
  }
  if (action === "inspect") return pageState(true);
  if (action === "screenshot") return pageState(false);

  if (action === "click") {
    assertApproved(body);
    const selector = String(body.selector || "").slice(0, 500);
    if (!selector) throw new Error("Enter a CSS selector for the element to click.");
    await activePage().locator(selector).first().click({ timeout: 10000 });
    return pageState(false);
  }
  if (action === "clickAt") {
    assertApproved(body);
    const x = Number(body.x), y = Number(body.y);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1360 || y < 0 || y > 900) throw new Error("Click coordinates are outside the browser viewport.");
    await activePage().mouse.click(x, y);
    return pageState(false);
  }
  if (action === "type") {
    assertApproved(body);
    const selector = String(body.selector || "").slice(0, 500);
    const value = String(body.value ?? "");
    if (!selector || value.length > 2000) throw new Error("A selector and text of at most 2,000 characters are required.");
    await activePage().locator(selector).first().fill(value, { timeout: 10000 });
    return pageState(false);
  }
  if (action === "typeFocused") {
    assertApproved(body);
    const value = String(body.value ?? "");
    if (value.length > 2000) throw new Error("Text is limited to 2,000 characters per action.");
    await activePage().keyboard.type(value, { delay: 10 });
    return pageState(false);
  }
  if (action === "press") {
    assertApproved(body);
    const key = String(body.key || "");
    if (!ALLOWED_KEYS.has(key)) throw new Error("That key is not enabled for remote keyboard actions.");
    await activePage().keyboard.press(key);
    return pageState(false);
  }
  if (action === "scroll") {
    const delta = Math.max(-900, Math.min(900, Number(body.deltaY) || 0));
    await activePage().mouse.wheel(0, delta);
    return pageState(false);
  }
  if (action === "attachFile") {
    assertApproved(body);
    const name = safeName(body.name);
    const fullPath = path.join(FILES_DIR, name);
    const real = await fs.realpath(fullPath).catch(() => "");
    if (!real || path.dirname(real) !== await fs.realpath(FILES_DIR)) throw new Error("That workspace file does not exist.");
    const selector = String(body.selector || "").slice(0, 500);
    if (!selector) throw new Error("Choose the file input selector.");
    await activePage().locator(selector).setInputFiles(real, { timeout: 10000 });
    return pageState(false);
  }
  if (action === "browserDownload") {
    assertApproved(body);
    const selector = String(body.selector || "").slice(0, 500);
    if (!selector) throw new Error("Enter the download link or button selector.");
    const page = activePage();
    const downloadPromise = page.waitForEvent("download", { timeout: 20000 }).catch(error => ({ __downloadError: error }));
    await page.locator(selector).first().click({ timeout: 10000 });
    const download = await downloadPromise;
    if (download.__downloadError) throw new Error("The website did not start a download.");
    const name = safeName(download.suggestedFilename());
    const sourcePath = await download.path();
    if (!sourcePath) throw new Error("The website did not provide a downloadable file.");
    const data = await fs.readFile(sourcePath);
    const mime = getMimeFromName(name);
    assertFileSignature(data, name, mime);
    const usage = await workspaceUsage();
    if (usage.files.length >= REMOTE_WORKSPACE_LIMITS.maxFiles || usage.bytes + data.length > REMOTE_WORKSPACE_LIMITS.maxWorkspaceBytes) throw new Error("Workspace capacity reached.");
    const target = await createUniqueFilePath(name);
    await fs.writeFile(target.path, data, { flag: "wx" });
    return { file: { name: target.name, mimeType: mime, sizeBytes: data.length }, state: await pageState(false) };
  }

  if (action === "fileList") return workspaceUsage();
  if (action === "fileUploadStart") {
    const checked = validateRemoteWorkspaceFile({ name: body.name, mimeType: body.mimeType, sizeBytes: Number(body.sizeBytes) });
    if (!checked.allowed) throw new Error(checked.reason);
    const usage = await workspaceUsage();
    if (usage.files.length >= REMOTE_WORKSPACE_LIMITS.maxFiles || usage.bytes + checked.sizeBytes > REMOTE_WORKSPACE_LIMITS.maxWorkspaceBytes) throw new Error("Workspace capacity reached.");
    const uploadId = crypto.randomUUID();
    const tempPath = path.join(UPLOADS_DIR, uploadId + ".part");
    await fs.writeFile(tempPath, Buffer.alloc(0), { flag: "wx" });
    uploads.set(uploadId, { path: tempPath, name: checked.name, mimeType: checked.mimeType, sizeBytes: checked.sizeBytes, received: 0 });
    return { uploadId, chunkBytes: MAX_CHUNK_BYTES };
  }
  if (action === "fileUploadChunk") {
    const upload = uploads.get(String(body.uploadId || ""));
    if (!upload) throw new Error("Upload session expired. Please start the upload again.");
    const offset = Number(body.offset);
    const data = Buffer.from(String(body.dataBase64 || ""), "base64");
    if (!Number.isSafeInteger(offset) || offset !== upload.received || !data.length || data.length > MAX_CHUNK_BYTES || upload.received + data.length > upload.sizeBytes) {
      throw new Error("Upload chunk is invalid or out of order.");
    }
    await fs.appendFile(upload.path, data);
    upload.received += data.length;
    return { received: upload.received, sizeBytes: upload.sizeBytes };
  }
  if (action === "fileUploadFinish") {
    const file = await finishUpload(String(body.uploadId || ""));
    return { file, usage: await workspaceUsage() };
  }
  if (action === "fileDownloadStart") {
    const name = safeName(body.name);
    const fullPath = path.join(FILES_DIR, name);
    const real = await fs.realpath(fullPath).catch(() => "");
    if (!real || path.dirname(real) !== await fs.realpath(FILES_DIR)) throw new Error("That workspace file does not exist.");
    const stat = await fs.stat(real);
    if (!stat.isFile() || stat.size > REMOTE_WORKSPACE_LIMITS.maxFileBytes) throw new Error("This file cannot be downloaded.");
    const downloadId = crypto.randomUUID();
    downloads.set(downloadId, { path: real, name, sizeBytes: stat.size, mimeType: getMimeFromName(name), read: 0 });
    return { downloadId, name, sizeBytes: stat.size, mimeType: getMimeFromName(name), chunkBytes: MAX_CHUNK_BYTES };
  }
  if (action === "fileDownloadChunk") {
    const item = downloads.get(String(body.downloadId || ""));
    if (!item) throw new Error("Download session expired.");
    const offset = Number(body.offset);
    if (!Number.isSafeInteger(offset) || offset !== item.read || offset < 0 || offset > item.sizeBytes) throw new Error("Download range is invalid.");
    const data = await fs.open(item.path, "r");
    try {
      const length = Math.min(MAX_CHUNK_BYTES, item.sizeBytes - offset);
      const buffer = Buffer.alloc(length);
      const result = await data.read(buffer, 0, length, offset);
      const chunk = buffer.subarray(0, result.bytesRead);
      item.read += chunk.length;
      if (item.read >= item.sizeBytes) downloads.delete(String(body.downloadId));
      return { offset, dataBase64: chunk.toString("base64"), done: item.read >= item.sizeBytes };
    } finally { await data.close(); }
  }
  if (action === "fileWipe") {
    assertApproved(body);
    await fs.rm(FILES_DIR, { recursive: true, force: true });
    await fs.mkdir(FILES_DIR, { recursive: true });
    await fs.rm(UPLOADS_DIR, { recursive: true, force: true });
    await fs.mkdir(UPLOADS_DIR, { recursive: true });
    uploads.clear();
    downloads.clear();
    return workspaceUsage();
  }
  if (action === "fileDelete") {
    assertApproved(body);
    const name = safeName(body.name);
    const fullPath = path.join(FILES_DIR, name);
    const real = await fs.realpath(fullPath).catch(() => "");
    if (!real || path.dirname(real) !== await fs.realpath(FILES_DIR)) throw new Error("That workspace file does not exist.");
    await fs.unlink(real);
    return workspaceUsage();
  }
  if (action === "end") {
    shuttingDown = true;
    uploads.clear();
    downloads.clear();
    await context?.close().catch(() => {});
    await browser?.close().catch(() => {});
    browser = null; context = null; pages = []; activeTabId = null;
    return { ended: true };
  }
  throw new Error("Unsupported remote browser action.");
}

async function readRequestBody(request) {
  const parts = [];
  let total = 0;
  for await (const chunk of request) {
    total += chunk.length;
    if (total > MAX_JSON_BYTES) throw new Error("Request payload exceeds the remote browser limit.");
    parts.push(chunk);
  }
  return JSON.parse(Buffer.concat(parts).toString("utf8") || "{}");
}

function sendJson(response, status, value) {
  const body = Buffer.from(JSON.stringify(value));
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": String(body.length),
    "cache-control": "no-store, max-age=0",
    "x-content-type-options": "nosniff",
  });
  response.end(body);
}

const secret = String(process.env.ORION_WORKER_SECRET || "");
if (secret.length < 40) throw new Error("The remote browser worker secret is not configured.");

await fs.mkdir(FILES_DIR, { recursive: true });
await fs.mkdir(UPLOADS_DIR, { recursive: true });
await fs.rm(UPLOADS_DIR, { recursive: true, force: true });
await fs.mkdir(UPLOADS_DIR, { recursive: true });

const server = http.createServer(async (request, response) => {
  if (request.url === "/health" && request.method === "GET") {
    if (!timingSafeEqualText(request.headers.authorization?.replace(/^Bearer\s+/i, ""), secret)) {
      return sendJson(response, 401, { error: "Unauthorized." });
    }
    return sendJson(response, 200, { ok: true, browserReady: Boolean(browser?.isConnected() && context), workspaceReady: true });
  }
  if (request.url !== "/action" || request.method !== "POST") return sendJson(response, 404, { error: "Not found." });
  if (!timingSafeEqualText(request.headers.authorization?.replace(/^Bearer\s+/i, ""), secret)) return sendJson(response, 401, { error: "Unauthorized." });
  try {
    const body = await readRequestBody(request);
    const next = actionQueue.then(() => runAction(body));
    actionQueue = next.catch(() => {});
    const result = await next;
    return sendJson(response, 200, { ok: true, result });
  } catch (error) {
    return sendJson(response, 400, { ok: false, error: safeError(error), pendingRedirect });
  }
});

server.requestTimeout = 30000;
server.headersTimeout = 10000;
server.listen(PORT, "0.0.0.0", () => {
  console.log("ORION isolated remote browser worker listening on port " + PORT);
});

process.on("SIGTERM", async () => {
  shuttingDown = true;
  await context?.close().catch(() => {});
  await browser?.close().catch(() => {});
  server.close(() => process.exit(0));
});
