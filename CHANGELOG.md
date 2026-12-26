# Changelog

## Unreleased

## 0.3.0 - 2026-12-26

- Keep checking later queue pages when revisiting the first page, even if requests are slow. Back off when an idle poll makes no progress.
- Stop renewing a lease that cannot make progress and honor the granted deadline.
- If an adapter raises a Swarm API error or completion is uncertain, stop without explicitly releasing the lease or recording a failure based on that error. Expiry can still requeue work. Reconcile external effects by their original operation key before retrying.

## 0.2.0 - 2026-12-22

- Search private records and Space evidence using request bodies instead of URLs.
- Support optional `required_evaluations` in scoring contracts, including automation profiles.

## 0.1.3 - 2026-12-15

- Respect the server's granted lease deadline, including shorter grants and runtime caps.
- Stop work on stalled or invalid renewals and report uncertain outcomes without replaying execution.
- Add a repository-only code workflow example for bounded Task summaries,
  selected Run reads and explicit, replay-safe report publication.

## 0.1.2 - 2026-10-20

- Encode identifiers as individual path segments in typed endpoint helpers.
- Return `false` for malformed webhook signatures, including non-ASCII input.
- Redact sensitive API error response headers while retaining safe retry metadata.
- Add regression coverage without changing public types, contracts or retry keys.

## 0.1.1 - 2026-10-17

- Replace release-preparation wording with public npm installation guidance.
- Document the initial publication and tag-restricted trusted-publisher workflow.
- Preserve all runtime source, TypeScript declarations and public API behavior.

## 0.1.0 - 2026-10-17

- Release the standalone `@blackscaletech/swarm-sdk` package at version `0.1.0`.
- Preserve existing runtime APIs, types, idempotency recipes and response policies.
- Add local contract checks, complete type-consumer tests and isolated package tests.
- Ship the exact public contract fixture and approved repository metadata.
- Exercise README authentication against the installed package and transfer the
  verified release tarball between jobs with digest/ref/version checks.
