# @live-presenter/contracts

Shared contract `0.3.0` TypeScript types for `WsEvent` and manifests plus the
manifest-derived closed-inventory whitelist (`R-SC-01`, `R-CI-02`, `R-CI-03`).
Both Lane A and Lane B import this package; `0.3.0` adds optional
`candidate_step_index` in `ANTICIPATING` over `0.2.0` (`ADR-0008`).

Normative JSON Schemas remain in [`schemas/`](../../schemas/README.md); this
package mirrors those types for TypeScript consumers.

## Scripts

| Script | Command | Purpose |
| --- | --- | --- |
| `typecheck` | `pnpm --filter @live-presenter/contracts typecheck` | Strict TypeScript check with `tsc --noEmit`. |
| `test` | `pnpm --filter @live-presenter/contracts test` | Deterministic `node:test` suite via `tsx`. |
