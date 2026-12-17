# AI Usage Report: Minimal-MVP maintenance, contracts 0.3.0 and handoff documentation

- **Date**: 2026-12-16
- **Human owner**: @Jrgil20 (Jesús)
- **Tool(s)**: OpenCode, Antigravity (`agy`)
- **Model(s)**: deepseek-v4.1-flash
- **Project/Context**: `jeanethS/live-presenter` (`main` / closing-session PR branch), minimal viable MVP maintenance

## Session objective

Review the minimal-MVP human decision points, advance deterministic maintenance work without changing frozen contract semantics, implement the approved additive remote step/card proposal extension with tests in both lanes, and close with complete documentation and a PR for later continuation.

## Usage

| # | Prompt/instruction (summary) | Generated output (summary) | Accepted as-is |
| --- | --- | --- | --- |
| 1 | Act as maintenance engineer: read handoff/docs; advance agent-suitable work without touching frozen contract `0.2.0` or product semantics; ask necessary decisions one at a time; verify mandatory commands and report. | Migrated shared types/whitelist to `packages/contracts` (`@live-presenter/contracts`); hardened Lane A `Object.hasOwn` frame validation and template ID validation; added deterministic Lane B `verify-i1` loopback harness, test and evidence; updated status/handoff/ledger docs. | Yes (deterministic scope; contract/product decision deferred to human) |
| 2 | `si` — approval of the additive remote step proposal contract extension, then aligned with Jean's merged `ADR-0008` (`PR #5`). | Implemented contract `0.3.0` (`ADR-0008` / `D-08`): optional zero-based `candidate_step_index` in `ANTICIPATING` for remote `REVEAL_STEP` proposals (deferring `mic_qa` card proposals); schema, event example, `docs/03`, ADR-0005 and ADR-0008 updated together; Lane B emissions for `"siguiente punto"` and semantic steps; Lane A active-node/whitelist/step-bounds/open-card/version/confidence validation and Accept-to-Advance/guided countdown; tests in both lanes; refreshed I1 evidence. | Yes (reconciled to Jean's `ADR-0008` `candidate_step_index` shape) |
| 3 | `documenta` / `todo ... cierro por ahora ... de preferencia monta un pr o algo`, followed by PR #5 merge and PR #6 reconciliation. | Merged `origin/main` (`c802399`), removed duplicate ADR, updated ADR index/README/docs/02/docs/05/STATUS/handoff, created `ai-usage/` report and index, and updated PR #6 (`chore/contracts-0-3-0-maintenance`) for Jean's review. | Yes (documentation and PR for review) |

## Human modifications

None to generated artifacts. Human decisions and directives: approved the additive `D-08` contract extension, kept microphone capture and template storage decisions pending, required repository artifacts in English with no `Co-Authored-By`, and requested closing documentation plus a PR instead of pushing to `main`.

## Validation performed

- `python3 scripts/check_contracts.py` → `OK: 216 checks passed.`
- `pnpm -r typecheck` → OK for `packages/contracts`, Lane A and Lane B.
- `pnpm -r test` → OK: 398 tests (contracts 2 + Lane A 305 + Lane B 91).
- `pnpm --filter @live-presenter/lane-a build` → OK; only non-blocking `World` chunk-size warning.
- `pnpm --filter @live-presenter/lane-b verify-i1 -- --out evidence/2026-12-16-i1-automated-verification.json` → OK, 4/4 deterministic loopback checks, evidence updated to contract `0.3.0`.
- No real provider APIs, keys, physical microphone, browser/display pilot or latency/WER/cost benchmarks were executed or claimed.

## Resulting artifacts

- Contract/package: `packages/contracts/`, `schemas/ws-events.schema.json`, `schemas/manifest.schema.json`, `examples/ws-events.example.json`, `scripts/check_contracts.py`.
- Lane A: `apps/lane-a/src/live/inbound.ts`, `apps/lane-a/src/live/proposals.ts`, `apps/lane-a/src/app/hud-controller.ts`, `apps/lane-a/src/templates/ids.ts` and tests.
- Lane B: `apps/lane-b/src/server/lane-b-ws-server.ts`, `apps/lane-b/src/harness/i1-verification.ts`, `apps/lane-b/test/proposal-events.test.ts`, `apps/lane-b/evidence/2026-12-16-i1-automated-verification.json`.
- Documentation: `docs/03-data-contracts.md`, `docs/adr/0005-accept-to-advance.md`, `docs/adr/0008-step-candidate-in-anticipating.md`, `docs/02-architecture.md`, `docs/05-ux-hud-and-choreography.md`, `docs/06-mvp-roadmap.md`, `docs/10-ai-usage.md`, `docs/11-audio-provider-evaluation.md`, `odd/tasks/lane-a-stage-hud.md`, `odd/tasks/minimal-mvp-handoff.md`, `STATUS.md`, `README.md`, `ai-usage/INDEX.md`, `ai-usage/2026-12-16-mvp-contracts-proposals-maintenance.md`.
- Commits: `7f7f308` (contracts package), `438b11c` (Lane A review hardening), `ef02b0c` (I1 harness), `205a646` (remote step/card proposals), plus the closing documentation commit on PR branch `chore/contracts-0-3-0-maintenance`.

## Evaluation

- **Estimated savings**: Not quantified; reduced repetitive migration, test, schema-example synchronization and documentation work while keeping contract/product decisions with the human.
- **Observed limitations**: Required explicit human approval before changing the frozen contract; real cloud providers, physical microphone, browser/display rehearsal, pilot metrics and human I3 sign-off remain pending; Lane A build retains a non-blocking chunk-size warning.

## Session summary

- **Estimated duration**: 4 user turns; wall-clock duration not measured.
- **Key human decisions**: Approved additive contract `0.3.0` (`D-08`); kept microphone capture and template storage undecided; requested complete closing documentation and a PR.
- **Usage pattern**: Mixed — directive for implementation/verification and iterative for contract approval and closing documentation.
