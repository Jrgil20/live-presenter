# Status — Lane B foundations implemented

**Date:** 2026-12-16

Specification, rules and working contract schemas `0.2.0` are in place. Lane B has initial TypeScript foundations in `apps/lane-b/`; Lane A surfaces are not scaffolded yet.

## Done

- Agent guide (`AGENTS.md`) with symlinked tool entry points.
- Rules split by concern with stable `R-*` IDs (`rules/`).
- Structured docs (`docs/01`–`11`) and Proposed ADRs (`docs/adr/`).
- Working JSON Schemas `0.2.0` for manifest and WebSocket events (`schemas/`).
- Joint decisions `D-01`–`D-06` recorded in `docs/10-ai-usage.md`; D5 provider candidates and evaluation protocol documented in `docs/11-audio-provider-evaluation.md`.
- `pnpm-workspace.yaml` and Lane B package with audio capture abstractions, PCM16 framing, pure TS VAD/segmenter, bounded drop-oldest buffer, `AsrProvider` + `SimulatedAsrProvider`, and `RouterEngine` + `RouterProvider` port with lexical/semantic coordination, cooldown, UNDO blacklist, whitelist gate and fail-safe `HOLD`.
- Reference manifest with 4 nodes + 3 Q&A cards and an event sequence example (`examples/`).
- Zero-dependency contract validation (`scripts/check_contracts.py`) and Lane B typecheck/tests.

## Next step

- **Lane B (Jesús):** real streaming multilingual ASR adapter (compare with the same bilingual recordings), browser Web Audio capture wiring, real semantic `RouterProvider` adapter, Q&A routing from `mic_qa` to `qa_bank`, and end-to-end event wiring to Lane A.
- **Lane A (Jean):** 2D-first canvas, latency-masking choreography, private HUD, keyboard simulation (`1..4`, `Q1..Q3`, `Z`/`Backspace`).

Open contract questions are listed in `docs/07-open-questions-and-risks.md`; candidate evaluation is in `docs/11-audio-provider-evaluation.md`.
