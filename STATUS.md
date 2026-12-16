# Status — Specification scaffold (not implemented)

**Date:** 2026-12-16

This repository currently holds only the specification, agent rules and contract schemas derived from the original proposal (`docs/00-proposal-original.md`). There is no application code, pipeline or deployable artifact yet.

## Done

- Agent guide (`AGENTS.md`) with symlinked tool entry points.
- Rules split by concern with stable `R-*` IDs (`rules/`).
- Structured docs (`docs/01`–`08`) and Proposed ADRs (`docs/adr/`).
- Working JSON Schemas `0.2.0` for manifest and WebSocket events (`schemas/`).
- Joint decisions `D-01`–`D-04` resolved (state authority, transcript/state-sync events, trigger precedence + manifest approval + `C1`–`C7`, pnpm workspace layout) and recorded in `docs/10-ai-usage.md`.
- `pnpm-workspace.yaml` scaffold for `packages/contracts`, `apps/lane-a`, `apps/lane-b`.
- Reference manifest with 4 nodes + 3 Q&A cards and an event sequence example (`examples/`).
- Zero-dependency contract validation (`scripts/check_contracts.py`).

## Next step

Agree the shared contract in the first 20 minutes of the MVP session, then implement in parallel:

- **Lane A (Jean):** 2D-first canvas, latency-masking choreography, private HUD, keyboard simulation (`1..4`, `Q1..Q3`, `Z`/`Backspace`).
- **Lane B (Jesús):** dual-stream capture, streaming ASR with domain bias, two-lane router via `RouterProvider`, whitelist validation.

Open contract questions that need a decision first are listed in `docs/07-open-questions-and-risks.md`.
