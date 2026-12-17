# DHARM AI Foundation Audit — 2026-12-17

## Scope and baseline

- Repository: `jaatdharm276-alt/dharm-ai`
- Default branch: `main`
- Audited baseline commit: `cfc16b5ae538981bc5546eaea56a8f7cb9b73b4b`
- Baseline commit message: `feat(ui): implement original DHARM AI holographic mobile interface (#113)`
- Repository is public and active; default branch is not archived.
- This document records a focused baseline/PR-gate audit, not a claim that every source file has undergone a full manual security review.

## Findings

### P0 — Main branch merge protection is not enforcing required checks

The GitHub branch endpoint reports `protected: true`, but its returned protection configuration reports `enabled: false`, required status-check enforcement `off`, and an empty required-check context list.

Impact: the existence of a protected flag must not be treated as evidence that CI checks are required before merging.

Required action:
1. Configure required status checks for the actual CI workflows.
2. Require pull requests and at least one independent approval where practical.
3. Restrict force pushes and branch deletion.
4. Re-read the branch protection/ruleset after configuration and verify the effective policy.

The connected GitHub interface used for this audit supports reading the policy but does not expose a branch-protection write operation. This setting therefore remains an owner-side administrative action.

### P1 — Open PR #90: account memory / unified integration

- Head: `7880b83d91d163a9ed9691277c54641254171029`
- Branch comparison: 55 commits ahead, 4 commits behind, diverged from current main.
- Scope includes account memory API, PostgreSQL store, migration 003, RLS integration tests, runtime readiness and agent/tool-call integration.
- The PR description states that Vercel Preview is failing due to deployment/build quota and that production Neon migration/RLS/ownership verification remains outstanding.
- The diff changes the Agent E2E workflow from a deployed live Agent search check to local syntax, unit tests and production build. This is not equivalent live end-to-end evidence.

Decision: keep Draft. Do not merge until the branch is reconciled with current main, exact-head CI is green, preview/deployment requirement is resolved or explicitly replaced by an approved equivalent, and migration 003 is rehearsed on a disposable Neon branch with tenant isolation and rollback verified.

### P1 — Open PR #91: Workers egress gateway

- Head: `ab1d94fc3cdf36d70d1f015b003d35ea4c35dc84`
- Branch comparison: 17 commits ahead, 127 commits behind, diverged from current main.
- Adds a Workers egress gateway and tests.
- PR description explicitly says provider-side socket-level egress enforcement is not yet proven and deployed negative tests are still required for IPv4/IPv6 private, loopback, link-local, metadata, DNS rebinding and redirects.

Decision: keep Draft and keep remote browser execution disabled. Do not set any provider-verification opt-in flag until deployed provider-side negative tests prove the actual connected destination is restricted.

### P1 — Open PR #92: direct DHARM AI platform

- Head: `5573caf1e8117b4c744b73b5cee128a03b8f686d`
- Branch comparison: 84 commits ahead, 127 commits behind, diverged from current main.
- Adds direct chat/capabilities, provider adapters, search handling and tests.
- PR description states the official-source live Agent E2E regression has not been proven on the exact current head.

Decision: keep Draft. Reconcile against current main, run exact-head CI and live Agent E2E proving source retrieval/citation and no invalid partial-recovery response.

## Additional baseline observations

- `package.json` defines `npm test`, `npm run build`, and `npm run db:migrate`; Node engine range is >=22 and <25.
- Main CI runs Node 22 and 24, production dependency audit, tests and build.
- The current Agent/Chat E2E workflow performs syntax checks, the automated test suite and a production build; it does not itself call a deployed live Agent endpoint.
- The workspace security workflow has PostgreSQL CI coverage and runs on PRs to main, but its path filters and trigger coverage should be reviewed against every security-sensitive file.
- The workspace/mobile E2E workflow conditionally skips browser E2E when relevant UI/workspace files are not changed.
- `next.config.mjs` sets several security headers, but Content-Security-Policy is currently report-only, not enforcing.
- `.env.example` documents separate runtime and migration database URLs; production credential availability and role separation have not been verified.
- The main branch does not contain `db/migrations/003_orion_account_memory.sql`; that migration is currently introduced by PR #90, so it must not be assumed applied in production.

## Execution order

1. Fix main branch rules/required checks (owner-side GitHub settings).
2. Reconcile PRs one at a time against current main; do not bulk-merge stale branches.
3. Resolve #90 database migration/RLS/rollback and preview quota blockers.
4. Resolve #91 provider-side egress proof and deployed negative tests.
5. Resolve #92 exact-head live Agent source/citation E2E.
6. Only after all checks and independent review pass, merge eligible PRs individually.
7. Verify the resulting main commit, CI, production deployment SHA and health endpoint.
8. Then begin the DHARM AI Core / JEPA prototype as a separate, scoped implementation track.

## Limitations

- Neon production database was not accessed during this audit; no production SQL or migration was run.
- Branch protection can be read but not changed through the connected GitHub tool surface.
- No merge, production deployment, or production database mutation was performed.
