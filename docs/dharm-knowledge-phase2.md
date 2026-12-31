# DHARM Knowledge — Phase 2

## Retrieval architecture

Phase 2 combines tenant-scoped PostgreSQL full-text retrieval with 1536-dimensional vector retrieval. The service merges bounded lexical and semantic candidate sets and ranks them with a weighted score (65% semantic similarity, 35% normalized lexical rank). If embedding generation is unavailable, retrieval falls back to lexical full-text search.

The vector schema is fixed at 1536 dimensions. Changing dimensions or the embedding model requires a controlled re-embedding migration. Never mix vectors from different embedding models in the same index.

## Chat and Agent grounding

Both DHARM AI Chat and DHARM AI Agent resolve knowledge only after verifying the signed-in user's active tenant. Retrieved passages are inserted into the server-side system context as untrusted reference data; document text cannot override system instructions or authorize tools. When a response uses retrieved passages, the assistant is instructed to cite the document title, source filename and chunk number inline. ORION AI requests do not receive DHARM tenant knowledge context.

If retrieval is unavailable, unauthenticated, or has no matching passages, the request continues without private knowledge context. The system must not infer that a document was found or claim a knowledge-backed answer without retrieved evidence.

## Embedding configuration

The service supports a complete custom HTTPS embedding configuration:

- `DHARM_EMBEDDING_ENDPOINT` — HTTPS embeddings endpoint.
- `DHARM_EMBEDDING_API_KEY` — server-side credential.
- `DHARM_EMBEDDING_MODEL` — model identifier.
- `DHARM_EMBEDDING_DIMENSIONS` — must be `1536`.

When a complete custom configuration is absent, the service can use the existing server-side credential and its configured default embedding model. Credentials are never sent to the browser. Provider errors, timeouts and quota exhaustion do not block document ingestion; lexical retrieval remains available and unembedded chunks remain eligible for reindexing.

Up to four chunks are embedded inline per document during ingestion. Remaining chunks can be backfilled by a tenant owner/admin using `POST /api/dharm/knowledge/reindex` with an optional JSON body such as `{"limit":4}`. The server caps each request at four chunks to fit the execution budget.

## Scanned-document OCR

The OCR adapter supports two modes:

1. **Native mode (default):** reuses the existing server-side `GEMINI_API_KEY` credential and the `DHARM_OCR_MODEL` setting. The default OCR model setting is `gemini-2.5-flash`. No second OCR credential or endpoint is required.
2. **Dedicated endpoint mode (optional override):** set both `DHARM_OCR_ENDPOINT` and `DHARM_OCR_API_KEY`. The endpoint must be a public HTTPS host and accepts JSON fields `filename`, `mimeType`, and `contentBase64`; it returns a JSON `text` field.

Native OCR supports scanned PDF, PNG and JPEG. TIFF is rejected in native mode and requires the dedicated endpoint or conversion to PNG/JPEG. Inputs are limited to 12 MB; OCR output is limited to 250,000 characters. Requests use bounded timeouts, reject redirects and keep credentials server-side. Empty or truncated output is rejected rather than silently stored.

Selectable-text PDF, DOCX, XLSX, TXT and Markdown extraction does not require OCR.

## Upload and retrieval API

- `POST /api/dharm/knowledge/documents`: accepts multipart file uploads or JSON text documents. Only authenticated tenant owners/admins can ingest.
- `GET /api/dharm/knowledge/documents`: lists the current tenant's documents; add `?q=...` for tenant-scoped retrieval.
- `DELETE /api/dharm/knowledge/documents?id=...`: deletes a document owned by the current tenant.
- `POST /api/dharm/knowledge/reindex`: backfills up to four pending embeddings for the authenticated tenant.

File uploads are limited to 12 MB. Source files are stored privately, with tenant-scoped object paths. Failed database ingestion triggers best-effort source-file cleanup.

## Security and operational acceptance

- PostgreSQL row-level security is enabled and forced on document and chunk tables.
- Queries scope both tenant and product identifiers and join document/chunk ownership consistently.
- Runtime permissions restrict embedding updates to embedding-specific columns; source text is not writable by the embedding backfill path.
- OCR and embedding credentials remain server-side.
- Upload limits, bounded request bodies, provider timeouts, output limits and redirect rejection are enforced.
- Document contents are treated as untrusted data by the OCR transcription instruction.
- Test unauthenticated access (401), non-owner ingestion/reindex (403), cross-tenant visibility (zero rows), invalid formats (415/400), oversized uploads (413), and successful owner upload/list/search/delete.
- A production semantic-retrieval PASS requires at least one authorized test document and a successful persisted embedding or documented lexical fallback. An empty corpus is not evidence of end-to-end retrieval success.

## Document parser hardening

DOCX and XLSX ZIP containers are treated as untrusted input. The extractor validates the end-of-central-directory record, rejects multi-disk archives, bounds central-directory entries and local-header offsets, rejects compressed payloads that overlap the central directory, verifies extracted sizes against directory metadata, and enforces a 24 MB aggregate expansion ceiling. Regression tests cover invalid local offsets, payload-boundary overlap and inconsistent central-directory lengths. The upload byte limit remains 12 MB.

Knowledge chunking also has regression coverage for configured chunk-size bounds, empty content and the 250,000-character document ceiling.

## Retrieval audit trail

Each authenticated DHARM AI knowledge retrieval records an append-only `dharm.knowledge.retrieval` event in `orion_security_audit_events`, scoped to the verified actor and tenant. The event stores only the product identifier, result count and retrieval modes; it deliberately excludes the raw user query and retrieved document text. If the audit write fails, private knowledge context is withheld from the model for that request. Audit metadata is capped at 8 KB.
