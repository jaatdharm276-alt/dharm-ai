# ORION Browser & File Workspace V1

## Included
- `/workspace` route with a restricted client-side website preview and private cloud file workspace.
- Browser preview accepts HTTP(S) URLs through the shared client policy, rejects local/private/reserved address literals, internal hostnames, embedded credentials and non-standard ports, and runs in a sandboxed iframe without same-origin privileges.
- File upload, filename search, details, download and delete through the workspace API and private Vercel Blob storage.
- Files are stored under a random per-workspace session prefix. The API requires a signed HttpOnly, SameSite=Strict workspace cookie and checks same-origin for upload/delete.
- Supported file extensions: TXT, MD, JSON, CSV, PDF, PNG, JPG/JPEG, WEBP, DOCX and XLSX.
- Maximum 10 MiB per file. The server validates filename, extension/MIME pairing and basic file signatures for PDF, PNG, JPEG, WEBP, DOCX and XLSX.

## Important boundaries
- The workspace cookie is an anonymous browser-session identifier, not a GitHub login or authenticated ORION tenant identity. It does not provide account recovery, cross-device sync, team sharing or tenant-level access controls.
- Private Blob storage requires the server-side `BLOB_READ_WRITE_TOKEN`. Never expose it in a `NEXT_PUBLIC_*` variable or client bundle.
- Browser preview is client-side. It is not a remote browser and does not provide cloud click/type automation, screenshot capture, authenticated browser sessions or guaranteed rendering. Sites may block iframe embedding.
- Client URL validation blocks known private/reserved hostnames and IP literals. It does not resolve DNS and cannot prevent DNS rebinding; the page is not a server-side proxy, but the browser-side preview is not a hardened network sandbox.
- The iframe sandbox is a browser-side containment measure, not a security boundary against every browser or website exploit.
- MIME and basic signature checks are not malware scanning or content sanitization. Treat uploaded files as untrusted.
- No malware scanning, encrypted customer-managed storage, immutable audit history, formal retention/deletion policy, backup/restore guarantee or enterprise tenant isolation is included.
- Clearing browser cookies can make the anonymous workspace inaccessible even if its private blobs remain stored. Users should keep their own backups.

## Before production claims of a full remote browser/cloud workspace
Implement authenticated account-to-tenant workspace binding, DNS resolution and rebinding defenses for any server-side fetch, isolated remote browser execution, malware scanning, owner-approved spend controls, durable session registry and kill switch, audit/retention controls, and adversarial end-to-end tests. Do not enable paid remote-browser sessions without explicit owner approval.
