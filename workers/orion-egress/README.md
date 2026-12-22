# ORION default-deny egress gateway

This Worker is a restricted, authenticated HTTPS retrieval gateway. It is not an interactive browser and does not claim to provide complete SSRF protection by application code alone.

## Source and deployment

- Deploy as a separate Worker from this directory: `workers/orion-egress`.
- Set secret `ORION_EGRESS_TOKEN` with `wrangler secret put ORION_EGRESS_TOKEN`.
- Keep `ORION_EGRESS_ALLOWED_HOSTS` empty until an explicit host is approved.
- Keep `ORION_EGRESS_PROVIDER_EGRESS_POLICY_VERIFIED` unset or `false` until the deployed Worker passes the live provider-protection verification described below.
- Do not enable the existing Browser Run adapter as a fallback.

## Application-layer controls

- Authenticated POST only; request bodies are limited to 16 KiB.
- Empty allowlist denies all outbound requests.
- HTTPS/443 only; exact hostname allowlist; literal IP, local, and reserved hostname rejection.
- Redirects are not followed; caller must submit an independently approved URL.
- Upstream timeout is 10 seconds and response body is limited to 64 KiB.
- No cookies or caller-supplied headers are forwarded.

## Cloudflare edge protections and required live verification

Cloudflare documents that deployed Workers' global `fetch()` is blocked at the edge for private, loopback, link-local, reserved IPv4/IPv6, and internal Cloudflare IP destinations, including hostnames that resolve to those ranges:
https://developers.cloudflare.com/workers/runtime-apis/fetch/

The documented behavior is provider-level protection for global `fetch()`; this Worker does not resolve or pin DNS answers itself. Before enabling outbound requests, verify the deployed Worker in a controlled test zone with:
1. Private and loopback IPv4 literals.
2. IPv6 loopback and unique-local literals.
3. A controlled hostname resolving to a private/reserved IPv4 address.
4. A controlled hostname resolving to a private/reserved IPv6 address where supported.
5. A metadata destination and a redirect response to a private destination.
6. A controlled DNS answer change between test requests to exercise rebinding behavior.

Record request IDs, timestamps, and observed Cloudflare denial responses. Never test against third-party internal infrastructure. Keep the verification flag unset/false and the allowlist empty until the live evidence is reviewed. The flag is an operator gate, not the enforcement mechanism itself.

## Caller contract

POST JSON `{"url":"https://approved.example/path"}` with `Authorization: Bearer <token>` and `Content-Type: application/json`.
