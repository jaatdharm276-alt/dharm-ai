# DHARM AI Phase 1 — Secure Knowledge and Retrieval

## Implemented scope
- Additive PostgreSQL document and chunk storage.
- Forced tenant- and product-scoped row-level security.
- Active membership and verified user/tenant context enforced inside database transactions.
- Ingestion of TXT, Markdown, selectable-text PDF, DOCX and XLSX.
- ZIP expansion, archive-entry count, upload and extracted-text size limits for Office formats.
- Deterministic chunking, SHA-256 content identity and PostgreSQL full-text indexes.
- Tenant-scoped document listing, search and soft deletion.
- Authenticated API: only tenant owner/admin can ingest or delete.
- DHARM Chat retrieval uses only the authenticated tenant's knowledge; retrieved passages are marked untrusted and prompt-injection text is explicitly ignored.
- Source title, filename and chunk references are supplied to the model for inline citations.

## Deliberate limitations
- Scanned/image-only PDFs require OCR and are rejected with a clear error.
- PDF extraction supports common selectable-text content streams; complex font/CMap encodings, encrypted PDFs and uncommon filters may not yield complete text.
- Excel extraction covers workbook worksheet cell values and shared/inline strings; charts, formulas' cached values, images and macros are not executed.
- DOCX extraction reads the main document body; headers, footers, comments and embedded objects are not ingested.
- Retrieval currently uses PostgreSQL full-text lexical search. Embeddings, vector similarity, hybrid reranking and semantic evaluation are not enabled because a governed embedding model and dimensions have not been selected.
- Original uploaded files are retained in private Blob storage under tenant-scoped paths; PostgreSQL stores the private object reference, size, source metadata and extracted chunks. Downloads resolve the object only after active tenant authentication.
- Chat citations are model-rendered inline references to retrieved source metadata, not cryptographically verified quotation spans.

## Production deployment record — 2026-12-31
- GitHub PR #160 merged to main: `ccc99a4798c48d9d1695b63abd936b8ae00e70a8`.
- Migration 004 is applied to the Neon primary branch and recorded in `orion_schema_migrations`.
- Pre-migration point-in-time snapshot branch: `dharm-phase1-pre-migration-snapshot-20261231`.
- Runtime role `orion_runtime`: non-superuser, BYPASSRLS disabled, not owner of knowledge tables.
- Exact knowledge grants: documents SELECT/INSERT/UPDATE; chunks SELECT/INSERT. Unneeded DELETE/UPDATE privileges are revoked.
- Both knowledge tables have RLS enabled and forced; production no-context reads return zero rows.
- Tenant A/B isolation, no-context denial, cross-tenant write rejection, lexical retrieval and soft-delete visibility were verified on an isolated Neon validation branch.
- Vercel production deployment for the merge commit reached READY; runtime error-log query returned no error/fatal records in the first 15-minute observation window.

## Remaining product boundaries
- OCR for scanned PDFs is not available.
- Embeddings/vector similarity/reranking are deferred until a governed embedding endpoint and dimensions are selected.
- Inline citations are model-rendered references to retrieved source metadata, not cryptographically verified quotation spans.
