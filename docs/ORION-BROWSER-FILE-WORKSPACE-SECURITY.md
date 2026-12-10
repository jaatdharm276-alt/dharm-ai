# ORION Browser and File Workspace Security Contract

Scope: this document describes the browser/file guardrail helper and its limits; it is not a statement that the entire ORION app lacks a workspace UI or file API. The app has a restricted `/workspace` preview and private Vercel Blob file endpoints, documented separately in `ORION-BROWSER-FILE-WORKSPACE-V1.md`. Those features are not a remote browser runtime, malware scanner, authenticated tenant workspace, or proof of production-grade network isolation.

## Browser policy boundary
- Accept only absolute HTTP(S) URLs; reject embedded credentials, local/internal hostnames, private, loopback, link-local, multicast, documentation, benchmarking, and reserved IP literals, plus non-standard ports.
- Normalize a terminal DNS dot before local-host checks.
- Redirects are restricted to the exact same origin; a cross-origin destination requires a new user-approved navigation.
- Public page extraction is read-only by default. Click, type, and download require explicit approval for the exact action and page.
- Authenticated sessions are disabled.
- Important limitation: URL validation only checks the hostname string and IP literals. It does not resolve DNS and cannot prevent DNS rebinding or a public hostname resolving to a private address.

## File workspace policy boundary
- Relative paths only; reject traversal, absolute paths, hidden paths, environment/secret-like names, control characters, Windows alternate data stream separators, trailing dots/spaces, and overlong path segments.
- Allowlist extensions and declared MIME types; enforce a hard maximum of 10 MiB (default 10 MiB).
- The helper validates declared MIME metadata, not file signatures or content. A future upload adapter must inspect actual bytes, reject polyglots/active content where applicable, scan malware, and enforce decompression/archive limits.
- Every runtime operation must derive the authenticated user ID server-side and bind it to a server-issued per-run workspace ID. Never trust owner IDs, permissions, or workspace IDs supplied by the client.
- Read/search require read permission; create/edit/export require write; delete requires delete permission.

## Required work before enabling end-user features
1. Browser adapter: resolve DNS, reject every non-public answer, pin the validated address for the connection, preserve TLS hostname verification, re-check each redirect, and cap response bytes, content types, and execution time.
2. Browser isolation: execute in a separately sandboxed process/container with no ambient credentials, filesystem access, cloud metadata access, or unrestricted network egress.
3. File adapter: use a persistent private object store with server-generated object keys, authenticated authorization on every operation, content-signature checks, malware scanning, audit events, retention/deletion controls, and size/archive limits.
4. Product integration: add explicit user consent and per-action approvals, UI status/source attribution, cancellation, and safe error handling.
5. Verification: add end-to-end tests for DNS rebinding/private resolution, redirects, isolation boundaries, MIME spoofing, malicious files, cross-user access, workspace expiry, and deletion.

## Release gate
This PR is mergeable only as a reusable policy foundation. It does not enable browser automation or file workspace in Production. Do not expose or advertise those capabilities until all required runtime, storage, isolation, and end-to-end controls above are implemented and independently tested.
