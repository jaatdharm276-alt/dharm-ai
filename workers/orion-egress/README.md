# ORION default-deny egress gateway (restricted fetch)

This Worker is a fail-closed, authenticated, host-allowlisted HTTP retrieval gateway. It is deliberately not a remote interactive browser and is not a complete SSRF/IP-pinning guarantee.

## Deploy configuration
- Set secret `ORION_EGRESS_TOKEN` with `wrangler secret put ORION_EGRESS_TOKEN`.
- Set `ORION_EGRESS_ALLOWED_HOSTS` to exact comma-separated hostnames. Empty means deny all.
- Keep `ORION_EGRESS_PROVIDER_EGRESS_POLICY_VERIFIED` unset or `false` by default. The Worker returns HTTP 503 without making an outbound request unless this is explicitly set to `true` after independent provider-side private/reserved-IP egress denial and live negative tests have been verified.
- Deploy as a separate Worker. Do not enable the existing Browser Run adapter as a fallback.
- Caller must POST JSON `{"url":"https://approved.example/path"}` with `Authorization: Bearer <token>`.

## Enforced here
- Authenticated POST only; empty allowlist denies.
- HTTPS/443 only; exact hostname allowlist; literal IP/local/reserved hostname rejection.
- Redirects are not followed; caller must submit a separately approved URL.
- 10-second timeout and 64 KiB response cap; no cookies or caller-supplied headers forwarded.

## Security boundary not claimed
Cloudflare Worker `fetch()` performs provider-side DNS and socket establishment. This code does not pin the resolved IP, inspect the provider's selected socket address, or prove a provider-level private/reserved-IP egress deny. Therefore the runtime now has a separate fail-closed opt-in gate; setting it to `true` is an operator attestation, not a technical substitute for that control. DNS rebinding and provider resolver behavior require a separately enforceable Cloudflare egress policy or controlled outbound proxy and live account-level verification. Do not call this complete SSRF protection. Keep arbitrary browser automation disabled until that control is available and tested.
