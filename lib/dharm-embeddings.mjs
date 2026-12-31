import { isIP } from "node:net";
const DEFAULT_DIMENSIONS = 1536;
const MAX_BATCH = 32;
const MAX_TEXT_CHARS = 6000;
const DEFAULT_MODEL = "gemini-embedding-001";

function embeddingConfig(env = process.env) {
  const endpoint = String(env.DHARM_EMBEDDING_ENDPOINT || "").trim();
  const apiKey = String(env.DHARM_EMBEDDING_API_KEY || "").trim();
  const model = String(env.DHARM_EMBEDDING_MODEL || "").trim();
  const dimensions = Number(env.DHARM_EMBEDDING_DIMENSIONS || DEFAULT_DIMENSIONS);

  if (endpoint && apiKey && model) {
    let url;
    try { url = new URL(endpoint); } catch { throw new TypeError("DHARM_EMBEDDING_ENDPOINT must be a valid HTTPS URL."); }
    const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (url.protocol !== "https:" || url.username || url.password || url.hash ||
        isIP(hostname) || hostname === "localhost" || hostname.endsWith(".localhost") ||
        hostname.endsWith(".local") || hostname.endsWith(".internal")) {
      throw new TypeError("Embedding endpoint must be a public HTTPS host without credentials or a fragment.");
    }
    if (!Number.isInteger(dimensions) || dimensions !== DEFAULT_DIMENSIONS) {
      throw new RangeError("DHARM embeddings currently require exactly 1536 dimensions.");
    }
    return { provider: "openai-compatible", endpoint: url.toString(), apiKey, model, dimensions };
  }

  const nativeKey = String(env.GEMINI_API_KEY || "").trim();
  if (nativeKey) {
    const nativeModel = model || DEFAULT_MODEL;
    if (!/^[A-Za-z0-9._-]{1,100}$/.test(nativeModel)) throw new TypeError("Embedding model identifier is invalid.");
    return {
      provider: "native",
      endpoint: "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(nativeModel) + ":embedContent",
      apiKey: nativeKey,
      model: nativeModel,
      dimensions: DEFAULT_DIMENSIONS,
    };
  }
  return null;
}

function validateVector(vector, dimensions = DEFAULT_DIMENSIONS) {
  if (!Array.isArray(vector) || vector.length !== dimensions) {
    throw new TypeError("Embedding provider returned an unexpected vector dimension.");
  }
  const values = vector.map(Number);
  if (values.some(value => !Number.isFinite(value))) {
    throw new TypeError("Embedding provider returned a non-finite vector value.");
  }
  return values;
}

export function isDharmEmbeddingConfigured(env = process.env) {
  return Boolean(embeddingConfig(env));
}

export function getDharmEmbeddingReadiness(env = process.env) {
  try {
    const config = embeddingConfig(env);
    return {
      configured: Boolean(config),
      dimensions: config?.dimensions || DEFAULT_DIMENSIONS,
      model: config?.model || null,
      providerMode: config?.provider || null,
    };
  } catch (error) {
    return { configured: false, error: error.message };
  }
}

async function embedOne(text, config, taskType, fetchImpl) {
  const native = config.provider === "native";
  const response = await fetchImpl(config.endpoint, {
    method: "POST",
    headers: native
      ? { "x-goog-api-key": config.apiKey, "Content-Type": "application/json", "Accept": "application/json" }
      : { "Authorization": "Bearer " + config.apiKey, "Content-Type": "application/json", "Accept": "application/json" },
    body: JSON.stringify(native
      ? { content: { parts: [{ text }] }, taskType, outputDimensionality: config.dimensions }
      : { model: config.model, input: [text], dimensions: config.dimensions }),
    signal: AbortSignal.timeout(12_000),
    cache: "no-store",
    redirect: "error",
  });
  if (!response.ok) {
    const status = response.status;
    throw Object.assign(new Error("Embedding provider request failed."), {
      code: status === 429 ? "DHARM_EMBEDDING_RATE_LIMITED" : "DHARM_EMBEDDING_PROVIDER_ERROR",
      providerStatus: status,
    });
  }
  const payload = await response.json();
  const vector = native ? payload?.embedding?.values : payload?.data?.[0]?.embedding;
  return validateVector(vector, config.dimensions);
}

export async function createDharmEmbeddings(texts, { env = process.env, fetchImpl = fetch, taskType = "RETRIEVAL_DOCUMENT" } = {}) {
  if (!Array.isArray(texts) || texts.length < 1 || texts.length > MAX_BATCH) {
    throw new RangeError("Embedding batches must contain 1 to 32 text values.");
  }
  if (!["RETRIEVAL_DOCUMENT", "RETRIEVAL_QUERY"].includes(taskType)) {
    throw new TypeError("Embedding task type is invalid.");
  }
  const safeTexts = texts.map(text => {
    if (typeof text !== "string" || !text.trim() || text.length > MAX_TEXT_CHARS) {
      throw new TypeError("Each embedding input must contain 1 to 6000 characters.");
    }
    return text;
  });
  const config = embeddingConfig(env);
  if (!config) return null;

  if (config.provider === "openai-compatible") {
    const response = await fetchImpl(config.endpoint, {
      method: "POST",
      headers: { "Authorization": "Bearer " + config.apiKey, "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ model: config.model, input: safeTexts, dimensions: config.dimensions }),
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    });
    if (!response.ok) {
      const status = response.status;
      throw Object.assign(new Error("Embedding provider request failed."), {
        code: status === 429 ? "DHARM_EMBEDDING_RATE_LIMITED" : "DHARM_EMBEDDING_PROVIDER_ERROR",
        providerStatus: status,
      });
    }
    const payload = await response.json();
    const data = Array.isArray(payload?.data) ? payload.data : [];
    if (data.length !== safeTexts.length) throw new TypeError("Embedding provider returned an incomplete batch.");
    return [...data].sort((a, b) => Number(a.index) - Number(b.index))
      .map(item => validateVector(item.embedding, config.dimensions));
  }

  const vectors = [];
  for (let offset = 0; offset < safeTexts.length; offset += 4) {
    const group = safeTexts.slice(offset, offset + 4);
    const results = await Promise.all(group.map(text => embedOne(text, config, taskType, fetchImpl)));
    vectors.push(...results);
  }
  return vectors;
}

export function toPgVector(vector) {
  const values = validateVector(vector);
  return "[" + values.join(",") + "]";
}
