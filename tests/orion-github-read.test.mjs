import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
process.env.GITHUB_APP_ID = "123456";
process.env.GITHUB_APP_SLUG = "orion-ai";
process.env.GITHUB_APP_PRIVATE_KEY = privateKey.export({ type: "pkcs8", format: "pem" });
process.env.GITHUB_APP_SESSION_SECRET = "test-only-secret-that-is-at-least-32-characters";

const { inspectInstalledRepository } = await import("../lib/orion-github-read.mjs");

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("lists only paths from a repository granted to the installation", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || "GET" });
    if (String(url).includes("/app/installations/77/access_tokens")) {
      return jsonResponse({ token: "test-installation-token", expires_at: "2030-01-01T00:00:00Z" });
    }
    if (String(url).endsWith("/installation/repositories?per_page=100")) {
      return jsonResponse({ repositories: [{ full_name: "jaatdharm276-alt/dharm-ai" }] });
    }
    if (String(url).endsWith("/repos/jaatdharm276-alt/dharm-ai")) {
      return jsonResponse({ default_branch: "main" });
    }
    if (String(url).includes("/git/trees/main?recursive=1")) {
      return jsonResponse({
        sha: "abc123",
        tree: [
          { type: "blob", path: "package.json", size: 200 },
          { type: "blob", path: ".env.production", size: 80 },
          { type: "blob", path: "src/route.js", size: 300 },
        ],
      });
    }
    throw new Error("Unexpected URL " + url);
  };
  try {
    const result = await inspectInstalledRepository("77", "jaatdharm276-alt/dharm-ai", "list_files");
    assert.equal(result.repository, "jaatdharm276-alt/dharm-ai");
    assert.equal(result.commit_sha, "abc123");
    assert.deepEqual(result.files.map((item) => item.path), ["package.json", "src/route.js"]);
    assert.ok(calls.filter((item) => item.url.includes("/repos/")).every((item) => item.method === "GET"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("reads a bounded text file from an installation-granted repository", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).includes("/app/installations/77/access_tokens")) {
      return jsonResponse({ token: "test-installation-token", expires_at: "2030-01-01T00:00:00Z" });
    }
    if (String(url).endsWith("/installation/repositories?per_page=100")) {
      return jsonResponse({ repositories: [{ full_name: "jaatdharm276-alt/dharm-ai" }] });
    }
    if (String(url).endsWith("/repos/jaatdharm276-alt/dharm-ai")) {
      return jsonResponse({ default_branch: "main" });
    }
    if (String(url).includes("/contents/package.json?ref=main")) {
      return jsonResponse({
        type: "file",
        size: 12,
        sha: "blob123",
        encoding: "base64",
        content: Buffer.from('{"ok":true}').toString("base64"),
      });
    }
    throw new Error("Unexpected URL " + url);
  };
  try {
    const result = await inspectInstalledRepository("77", "jaatdharm276-alt/dharm-ai", "read_file", "package.json");
    assert.equal(result.content, '{"ok":true}');
    assert.equal(result.blob_sha, "blob123");
    assert.equal(result.start_line, 1);
    assert.equal(result.end_line, 1);
    assert.equal(result.total_lines, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects repositories not granted to the connected installation", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("/app/installations/77/access_tokens")) {
      return jsonResponse({ token: "test-installation-token", expires_at: "2030-01-01T00:00:00Z" });
    }
    if (String(url).endsWith("/installation/repositories?per_page=100")) {
      return jsonResponse({ repositories: [] });
    }
    throw new Error("Repository metadata must not be requested for an ungranted repository.");
  };
  try {
    await assert.rejects(
      inspectInstalledRepository("77", "someone-else/private-repo", "list_files"),
      /not granted/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects environment files and traversal paths before network access", async () => {
  await assert.rejects(
    inspectInstalledRepository("77", "jaatdharm276-alt/dharm-ai", "read_file", ".env.production"),
    /Environment files cannot be read/,
  );
  await assert.rejects(
    inspectInstalledRepository("77", "jaatdharm276-alt/dharm-ai", "read_file", "../package.json"),
    /safe repository file path/,
  );
  for (const path of ["config/secrets.json", "docs/api-credentials.json", "certs/private_key.txt"]) {
    await assert.rejects(
      inspectInstalledRepository("77", "jaatdharm276-alt/dharm-ai", "read_file", path),
      /Secret, credential, and private-key files/,
    );
  }
});
