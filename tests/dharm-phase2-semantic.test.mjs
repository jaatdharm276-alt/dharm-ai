import test from "node:test";
import assert from "node:assert/strict";
import { createDharmEmbeddings, getDharmEmbeddingReadiness, toPgVector } from "../lib/dharm-embeddings.mjs";
import { extractScannedDocumentWithOcr, getDharmOcrReadiness } from "../lib/dharm-ocr.mjs";

const endpointEnv = {
  DHARM_EMBEDDING_ENDPOINT: "https://embedding.example.test/v1/embeddings",
  DHARM_EMBEDDING_API_KEY: "test-secret",
  DHARM_EMBEDDING_MODEL: "test-embedding-model",
  DHARM_EMBEDDING_DIMENSIONS: "1536",
};
const vector = () => Array.from({ length: 1536 }, (_, index) => index === 0 ? 1 : 0);

test("embedding readiness is disabled unless all explicit configuration is present", () => {
  assert.deepEqual(getDharmEmbeddingReadiness({}), { configured: false, dimensions: 1536, model: null, providerMode: null });
  assert.equal(getDharmEmbeddingReadiness(endpointEnv).configured, true);
  assert.equal(getDharmEmbeddingReadiness({ GEMINI_API_KEY: "test-secret" }).model, "gemini-embedding-001");
});

test("embedding client validates endpoint, batch and returned vector dimensions", async () => {
  const result = await createDharmEmbeddings(["tenant policy"], {
    env: endpointEnv,
    fetchImpl: async (url, options) => {
      assert.equal(url, endpointEnv.DHARM_EMBEDDING_ENDPOINT);
      assert.equal(options.method, "POST");
      assert.equal(options.headers.Authorization, "Bearer test-secret");
      return new Response(JSON.stringify({ data: [{ index: 0, embedding: vector() }] }), { status: 200 });
    },
  });
  assert.equal(result.length, 1);
  assert.equal(result[0].length, 1536);
  assert.match(toPgVector(result[0]), /^\[1,0,0/);
  const native = await createDharmEmbeddings(["query meaning"], {
    env: { GEMINI_API_KEY: "test-secret" },
    taskType: "RETRIEVAL_QUERY",
    fetchImpl: async (url, options) => {
      assert.match(url, /:embedContent$/);
      assert.equal(options.headers["x-goog-api-key"], "test-secret");
      const body = JSON.parse(options.body);
      assert.equal(body.taskType, "RETRIEVAL_QUERY");
      assert.equal(body.outputDimensionality, 1536);
      return new Response(JSON.stringify({ embedding: { values: vector() } }), { status: 200 });
    },
  });
  assert.equal(native[0].length, 1536);
  await assert.rejects(() => createDharmEmbeddings(["x"], {
    env: { ...endpointEnv, DHARM_EMBEDDING_ENDPOINT: "http://127.0.0.1:8080/embeddings" },
    fetchImpl: async () => { throw new Error("must not call"); },
  }), /HTTPS/);
  await assert.rejects(() => createDharmEmbeddings(["x"], {
    env: { ...endpointEnv, DHARM_EMBEDDING_ENDPOINT: "https://127.0.0.1/embeddings" },
    fetchImpl: async () => { throw new Error("must not call"); },
  }), /public HTTPS host/);
});

test("embedding client rejects malformed provider dimensions and handles provider outages", async () => {
  await assert.rejects(() => createDharmEmbeddings(["tenant policy"], {
    env: endpointEnv,
    fetchImpl: async () => new Response(JSON.stringify({ data: [{ index: 0, embedding: [1, 2] }] }), { status: 200 }),
  }), /unexpected vector dimension/);
  await assert.rejects(() => createDharmEmbeddings(["tenant policy"], {
    env: endpointEnv,
    fetchImpl: async () => new Response("unavailable", { status: 503 }),
  }), error => error.code === "DHARM_EMBEDDING_PROVIDER_ERROR");
});

test("OCR readiness reuses the existing server-side credential without a second OCR secret", () => {
  assert.deepEqual(getDharmOcrReadiness({}), { configured: false, mode: null, model: null });
  assert.deepEqual(getDharmOcrReadiness({ GEMINI_API_KEY: "server-secret" }), {
    configured: true, mode: "native", model: "gemini-2.5-flash",
  });
});

test("native OCR sends PDF and image bytes server-side and extracts verbatim text", async () => {
  for (const mimeType of ["application/pdf", "image/png", "image/jpeg"]) {
    const result = await extractScannedDocumentWithOcr({
      buffer: Buffer.from("sample-document-bytes"), filename: "scan", mimeType,
    }, {
      env: { GEMINI_API_KEY: "server-secret" },
      fetchImpl: async (url, options) => {
        assert.match(url, /models\/gemini-2\.5-flash:generateContent$/);
        assert.equal(options.headers["x-goog-api-key"], "server-secret");
        assert.equal(options.headers.Authorization, undefined);
        const body = JSON.parse(options.body);
        assert.equal(body.contents[0].parts[0].inline_data.mime_type, mimeType);
        assert.equal(body.contents[0].parts[0].inline_data.data, Buffer.from("sample-document-bytes").toString("base64"));
        assert.match(body.contents[0].parts[1].text, /transcribe/i);
        assert.equal(body.generationConfig.temperature, 0);
        return new Response(JSON.stringify({
          candidates: [{ finishReason: "STOP", content: { parts: [{ text: "  दस्तावेज़ की मूल सामग्री  " }] } }],
        }), { status: 200 });
      },
    });
    assert.equal(result, "दस्तावेज़ की मूल सामग्री");
  }
});

test("native OCR rejects unsupported TIFF and truncated or empty model output", async () => {
  await assert.rejects(() => extractScannedDocumentWithOcr({
    buffer: Buffer.from("x"), filename: "scan.tiff", mimeType: "image/tiff",
  }, { env: { GEMINI_API_KEY: "server-secret" }, fetchImpl: async () => { throw new Error("must not call"); } }),
  error => error.code === "DHARM_OCR_UNSUPPORTED_MIME");
  await assert.rejects(() => extractScannedDocumentWithOcr({
    buffer: Buffer.from("x"), filename: "scan.pdf", mimeType: "application/pdf",
  }, { env: { GEMINI_API_KEY: "server-secret" }, fetchImpl: async () => new Response(JSON.stringify({
    candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: "partial" }] } }],
  }), { status: 200 }) }), error => error.code === "DHARM_OCR_OUTPUT_TRUNCATED");
  await assert.rejects(() => extractScannedDocumentWithOcr({
    buffer: Buffer.from("x"), filename: "scan.pdf", mimeType: "application/pdf",
  }, { env: { GEMINI_API_KEY: "server-secret" }, fetchImpl: async () => new Response(JSON.stringify({ candidates: [] }), { status: 200 }) }),
  error => error.code === "DHARM_OCR_EMPTY_RESULT");
});

test("OCR adapter validates HTTPS and extracts bounded text from configured provider", async () => {
  const env = { DHARM_OCR_ENDPOINT: "https://ocr.example.test/extract", DHARM_OCR_API_KEY: "test-secret" };
  const result = await extractScannedDocumentWithOcr({
    buffer: Buffer.from("%PDF-1.4"), filename: "scan.pdf", mimeType: "application/pdf",
  }, {
    env,
    fetchImpl: async (url, options) => {
      assert.equal(url, env.DHARM_OCR_ENDPOINT);
      const body = JSON.parse(options.body);
      assert.equal(body.filename, "scan.pdf");
      assert.ok(body.contentBase64);
      return new Response(JSON.stringify({ text: "Scanned tenant policy text" }), { status: 200 });
    },
  });
  assert.equal(result, "Scanned tenant policy text");
  await assert.rejects(() => extractScannedDocumentWithOcr({
    buffer: Buffer.from("x"), filename: "scan.pdf", mimeType: "application/pdf",
  }, { env: { ...env, DHARM_OCR_ENDPOINT: "http://localhost:3000/ocr" } }), /HTTPS/);
  await assert.rejects(() => extractScannedDocumentWithOcr({
    buffer: Buffer.from("x"), filename: "scan.pdf", mimeType: "application/pdf",
  }, { env: { ...env, DHARM_OCR_ENDPOINT: "https://localhost/ocr" } }), /public HTTPS host/);
});
