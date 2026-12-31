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

## Deployment and acceptance gates
1. Run the dedicated disposable-PostgreSQL CI workflow, full unit suite, dependency audit and production build.
2. Verify runtime role is non-superuser, has BYPASSRLS disabled, does not own RLS tables, and has only the documented grants.
3. Apply migration 004 only after a production backup/restore point is confirmed.
4. Run authenticated cross-tenant negative tests with two real test tenants and verify zero cross-tenant reads/writes.
5. Enable production retrieval only after the production migration and grants are verified.

No production migration is performed by this change.
