# Status

**Date:** 2026-12-16

The specification, contracts and the first slices of both lanes exist. The lanes are not connected yet: Lane A runs with the keyboard and simulated voice events, Lane B with simulated ASR.

## Done

- Agent guide (`AGENTS.md`) with symlinked tool entry points.
- Rules split by concern with stable `R-*` IDs (`rules/`).
- Structured docs (`docs/01`–`11`) and Proposed ADRs (`docs/adr/`).
- Working JSON Schemas `0.2.0` for manifest and WebSocket events (`schemas/`).
- Joint decisions `D-01`–`D-06` recorded in `docs/10-ai-usage.md`; proposed `D-07` and D5 provider evaluation protocol + replay CLI commands documented in `docs/11-audio-provider-evaluation.md`.
- `pnpm-workspace.yaml` and Lane B package (`apps/lane-b/`, 66 passing `node:test` tests) with:
  - Audio capture abstractions, injectable Web Audio / `MediaStream` bridge with drift-free resampling, mandatory `echoCancellation`/`noiseSuppression`, and `manual_hud_only` Q&A fallback; PCM16 framing, pure TS VAD/segmenter, bounded drop-oldest buffer, and zero-dependency PCM16 WAV codec + `1.0×` replay harness.
  - `AsrProvider` port with `SimulatedAsrProvider`, `AssemblyAiAsrProvider`, `DeepgramAsrProvider`, optional pure-TS `LocalWhisperAsrProvider`, server-side header-authenticated `createNodeAsrSocketFactory()` and localhost `createLaneBWsServer()` (`/ws/asr-proxy`, `/ws/session`, `/health`, `/trace`); ASR `degraded` status wired to `RouterEngine` safe-hold mode (`R-AU-07`, `R-RT-10`).
  - B1 labeled corpus, hardened lexical matcher, partial deduplication and retraction, isolated `mic_qa` → `qa_bank` `QaRouter` (`R-CI-04`), cloud/SLM `RouterProvider` and `QaSemanticMatcher` adapters (`AnthropicJsonTransport`, `OpenAiCompatibleJsonTransport`), `RouterEngine`, `UtteranceArbitrator` (B6) and chronological `TransitionTrace` (`R-SC-06`).
- Reference manifest with 4 nodes + 3 Q&A cards and an event sequence example (`examples/`).
- Lane A stage and HUD (`apps/lane-a`) with 15 stage templates, specified in [`odd/tasks/lane-a-stage-hud.md`](./odd/tasks/lane-a-stage-hud.md).
- Zero-dependency contract validation (`scripts/check_contracts.py`) and Lane B typecheck/tests.

## Next step

- **Both:** settle the open points in the [Lane A spec](./odd/tasks/lane-a-stage-hud.md#open-with-jesús), then connect the lanes (I1).
- **Lane A (Jean):** review the look on the target projector and rehearse the interruption (I2).
- **Lane B (Jesús):** record the 3 bilingual master WAV takes and run the `D-07` replay benchmark against AssemblyAI/Deepgram with env API keys, validate physical microphone capture against `pnpm --filter @live-presenter/lane-b proxy`, and integrate WebSocket state-bus events with Lane A.

Open contract questions are listed in `docs/07-open-questions-and-risks.md`; candidate evaluation is in `docs/11-audio-provider-evaluation.md`.
