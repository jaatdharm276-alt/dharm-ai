const DEFAULT_DIMENSIONS = 1536;
const MAX_BATCH = 32;
const MAX_TEXT_CHARS = 6000;

function embeddingConfig(env = process.env) {
  const endpoint = String(env.DHARM_EMBEDDING_ENDPOINT || "").trim();
  const apiKey = String(env.DHARM_EMBEDDING_API_KEY || "").trim();
  const model = String(env.DHARM_EMBEDDING_MODEL || "").trim();
  const dimensions = Number(env.DHARM_EMBEDDING_DIMENSIONS || DEFAULT_DIMENSIONS);
  if (!endpoint || !apiKey || !model) return null;
  let url;
  try { url = new URL(endpoint); } catch { throw new TypeError("DHARM_EMBEDDING_ENDPOINT must be a valid HTTPS URL."); }
  if (url.protocol !== "https:" || url.username || url.password || url.hash) {
    throw new TypeError("Embedding endpoint must use HTTPS and must not contain credentials or a fragment.");
  }
  if (!Number.isInteger(dimensions) || dimensions !== DEFAULT_DIMENSIONS) {
    throw new RangeError("DHARM embeddings currently require exactly 1536 dimensions.");
  }
  return { endpoint: url.toString(), apiKey, model, dimensions };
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
  return Boolean(env.DHARM_EMBEDDING_ENDPOINT && env.DHARM_EMBEDDING_API_KEY && env.DHARM_EMBEDDING_MODEL);
}

export function getDharmEmbeddingReadiness(env = process.env) {
  try {
    const config = embeddingConfig(env);
    return { configured: Boolean(config), dimensions: config?.dimensions || DEFAULT_DIMENSIONS, model: config?.model || null };
  } catch (error) {
    return { configured: false, error: error.message };
  }
}

export async function createDharmEmbeddings(texts, { env = process.env, fetchImpl = fetch } = {}) {
  if (!Array.isArray(texts) || texts.length < 1 || texts.length > MAX_BATCH) {
    throw new RangeError("Embedding batches must contain 1 to 32 text values.");
  }
  const safeTexts = texts.map(text => {
    if (typeof text !== "string" || !text.trim() || text.length > MAX_TEXT_CHARS) {
      throw new TypeError("Each embedding input must contain 1 to 6000 characters.");
    }
    return text;
  });
  const config = embeddingConfig(env);
  if (!config) return null;

  const response = await fetchImpl(config.endpoint, {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + config.apiKey,
      "Content-Type": "application/json",
      "Accept": "application/json",
    },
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
  const ordered = [...data].sort((a, b) => Number(a.index) - Number(b.index));
  return ordered.map(item => validateVector(item.embedding, config.dimensions));
}

export function toPgVector(vector) {
  const values = validateVector(vector);
  return "[" + values.join(",") + "]";
}
