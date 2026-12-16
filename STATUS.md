# Status

**Date:** 2026-12-16

The specification, contracts and the first slices of both lanes exist. The lanes are not connected yet: Lane A runs with the keyboard and simulated voice events, Lane B with simulated ASR.

## Done

- Agent guide (`AGENTS.md`) with symlinked tool entry points.
- Rules split by concern with stable `R-*` IDs (`rules/`).
- Structured docs (`docs/01`–`11`) and Proposed ADRs (`docs/adr/`).
- Working JSON Schemas `0.2.0` for manifest and WebSocket events (`schemas/`).
- Joint decisions `D-01`–`D-06` recorded in `docs/10-ai-usage.md`; D5 provider candidates and evaluation protocol documented in `docs/11-audio-provider-evaluation.md`.
- `pnpm-workspace.yaml` and Lane B package with audio capture abstractions, PCM16 framing, pure TS VAD/segmenter, bounded drop-oldest buffer, `AsrProvider` + `SimulatedAsrProvider`, and `RouterEngine` + `RouterProvider` port with lexical/semantic coordination, cooldown, UNDO blacklist, whitelist gate and fail-safe `HOLD`.
- Reference manifest with 4 nodes + 3 Q&A cards and an event sequence example (`examples/`).
- Lane A stage and HUD (`apps/lane-a`), specified in [`odd/tasks/lane-a-stage-hud.md`](./odd/tasks/lane-a-stage-hud.md).
- Zero-dependency contract validation (`scripts/check_contracts.py`) and Lane B typecheck/tests.

## Next step

- **Both:** settle the open points in the [Lane A spec](./odd/tasks/lane-a-stage-hud.md#open-with-jesús), then connect the lanes (I1).
- **Lane A (Jean):** review the look on the target projector and rehearse the interruption (I2).
- **Lane B (Jesús):** real streaming multilingual ASR adapter (compare with the same bilingual recordings), browser Web Audio capture wiring, real semantic `RouterProvider` adapter, Q&A routing from `mic_qa` to `qa_bank`, and end-to-end event wiring to Lane A.

Open contract questions are listed in `docs/07-open-questions-and-risks.md`; candidate evaluation is in `docs/11-audio-provider-evaluation.md`.
