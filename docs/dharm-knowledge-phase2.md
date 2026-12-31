# DHARM Knowledge — Phase 2

## Retrieval architecture

Phase 2 adds PostgreSQL vector search to the Phase 1 tenant-scoped lexical search. Retrieval uses a bounded lexical candidate set and a bounded cosine-similarity candidate set, merges the candidates, and ranks them with a weighted score. The default weighting is 65% semantic similarity and 35% normalized lexical rank. If the embedding service is unavailable, the request falls back to lexical full-text search.

The vector schema is fixed at 1536 dimensions. Changing dimensions or the embedding model requires a controlled re-embedding migration; do not mix vectors from different models in the same index.

## Embedding configuration

The application first accepts a complete custom OpenAI-compatible configuration:

- `DHARM_EMBEDDING_ENDPOINT` — full HTTPS embeddings endpoint URL.
- `DHARM_EMBEDDING_API_KEY` — server-side secret.
- `DHARM_EMBEDDING_MODEL` — model identifier.
- `DHARM_EMBEDDING_DIMENSIONS` — must be `1536`.

If no complete custom configuration is present, the service can use the existing server-side embedding credential with the configured default 1536-dimensional model. No key is sent to the browser. Provider failures, timeouts and quota exhaustion do not block document ingestion or ordinary chat; they cause lexical fallback and leave chunks eligible for reindexing.

Up to four chunks per document are embedded inline during ingestion when configured; remaining chunks stay eligible for reindexing. Existing Phase 1 chunks can be backfilled by a tenant owner/admin using `POST /api/dharm/knowledge/reindex` with an optional JSON `{"limit":4}` body. The limit is bounded to 4 per request to fit serverless execution time.

## OCR configuration

Scanned PDF and image uploads use a server-side OCR adapter:

- `DHARM_OCR_ENDPOINT` — full HTTPS endpoint.
- `DHARM_OCR_API_KEY` — server-side secret.

The endpoint accepts JSON with `filename`, `mimeType`, and `contentBase64`, and returns JSON with a `text` string. Inputs are limited to 12 MB and output to 250,000 characters. The application rejects non-HTTPS endpoints and never exposes the credential to clients.

OCR remains unavailable until a compatible endpoint and secret are configured. Selectable-text PDF, DOCX, XLSX, TXT and Markdown extraction continues to work without OCR configuration.

## Security and operations

- Existing tenant/product RLS remains authoritative for both lexical and vector candidate queries.
- The runtime role receives column-level UPDATE only for `embedding`, `embedding_model`, and `embedding_updated_at`; it cannot rewrite chunk source text.
- Source files remain private and tenant-scoped.
- Embedding and OCR calls have bounded timeouts, input sizes and output dimensions.
- No raw provider errors or secrets are returned to clients.
- Keep retrieval fallback enabled until the configured embedding endpoint passes live smoke tests and backfill coverage is measured.
