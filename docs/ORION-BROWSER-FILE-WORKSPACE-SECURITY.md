# ORION Browser and File Workspace Security Contract

Status: security foundation only. This does not provide a browser runtime, file storage, upload endpoint, malware scanner, or user interface.

## Browser boundary
- Only HTTP(S) URLs; reject embedded credentials, local/private/reserved IP literals, internal hostnames and non-standard ports.
- Redirects are restricted to the exact same origin; cross-origin navigation requires a new user-approved request.
- Public page extraction is read-only by default. Click, type and download require explicit approval for the exact action/page.
- Authenticated sessions are disabled in this first boundary.
- A production browser adapter must additionally resolve DNS and validate every resolved address at connection time, pin the connection to the validated address, re-check every redirect, enforce response byte/time limits, and run in an isolated browser process. URL validation alone does not prevent DNS rebinding.

## File workspace boundary
- Relative paths only; reject traversal, hidden paths, environment files and secret-like paths.
- Allowlist extensions and MIME types; enforce a 10 MiB default file size limit.
- Every operation must bind both authenticated user ID and per-run workspace ID.
- Read/search require read permission; create/edit/export require write; delete requires delete permission.

## Release gate
These pure policy helpers are not wired to a browser or file runtime. Do not advertise browser automation or file workspace as available until storage/runtime adapters, malware/content scanning, audit events, retention/deletion controls, and end-to-end authorization tests are implemented.
