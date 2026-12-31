# DHARM AI Phase 1 — Secure Knowledge Foundation

## Scope
This migration introduces an additive, tenant- and product-isolated PostgreSQL knowledge store. It stores document metadata and bounded text chunks, with indexed PostgreSQL full-text retrieval as the first retrieval backend.

## Security contract
- Every document and chunk is scoped to a tenant and the DHARM AI product.
- RLS is enabled and forced on both tables.
- Policies fail closed when verified tenant/user context is absent.
- Active tenant membership is checked server-side by PostgreSQL policy.
- Chunk rows are constrained to the same document, tenant and product.
- Deleted or non-ready documents are excluded from chunk reads.
- Metadata and content sizes are bounded.

## Deliberate limitations
- This is the storage foundation, not a complete upload/RAG API.
- PDF/DOCX/XLSX extraction, object storage integration, embedding generation, semantic vector search, citation UI, and end-to-end live retrieval are not included in this migration.
- Full-text search is the initial lexical retrieval baseline. Vector search must be introduced only after model/provider policy, embedding dimensions, and tenant-filtered index strategy are fixed.
- No production database migration is run automatically by this change.

## Deployment gate
Apply through the existing migration runner only after the pull request's PostgreSQL CI passes and a reviewed production backup/restore point exists. Verify migration ledger, RLS flags, policies and runtime grants before enabling application routes.
