# ORION Browser & File Workspace V1

## Included
- `/workspace` route with a restricted browser preview and a local file workspace.
- Browser preview accepts public HTTP(S) URLs only, rejects local/private/reserved address literals, embedded credentials and non-standard ports, and runs in a sandboxed iframe without same-origin privileges.
- File upload, filename search, details, download and delete using browser IndexedDB.
- Supported file extensions: TXT, MD, JSON, CSV, PDF, PNG, JPG/JPEG, WEBP, DOCX and XLSX.
- Maximum 10 MiB per file; declared MIME type must match the allowlist.

## Important boundaries
- Browser preview is client-side. It is not a remote browser and does not provide click/type automation, screenshot capture, authenticated sessions, cookies, browser downloads, or guaranteed rendering. Sites may block iframe embedding.
- Iframe sandbox is a browser-side containment measure, not a security boundary against every browser or website exploit. The app does not proxy website requests from the server.
- File contents remain in IndexedDB in the current browser profile/device. They are not uploaded to ORION servers, synced, backed up, shared across users/devices, or analyzed by the AI.
- Clearing browser storage can remove local workspace files. Users should keep their own backups.
- MIME checks use browser-provided metadata; they are not content-signature validation or malware scanning.
- This version does not include account authentication, server-side workspace authorization, cloud object storage, audit logs, retention/deletion policies, team sharing, or enterprise-grade isolation.

## Before Production claims of a full browser/cloud workspace
Implement DNS resolution and rebinding defenses for any server-side fetch, isolated remote browser execution, content-signature inspection and malware scanning, authenticated server-side authorization, encrypted object storage, audit/retention controls, explicit interaction consent, and adversarial end-to-end tests.
