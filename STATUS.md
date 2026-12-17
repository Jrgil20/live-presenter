# Status — Lane B foundations implemented

**Date:** 2026-12-16

Specification, rules and working contract schemas `0.2.0` are in place. Lane B has initial TypeScript foundations in `apps/lane-b/`; Lane A surfaces are not scaffolded yet.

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
- Zero-dependency contract validation (`scripts/check_contracts.py`) and Lane B typecheck/tests.

## Next step

- **Lane B (Jesús):** record the 3 bilingual master WAV takes and run the `D-07` replay benchmark against AssemblyAI/Deepgram with env API keys, validate physical microphone capture against `pnpm --filter @live-presenter/lane-b proxy`, and integrate WebSocket state-bus events with Lane A.
- **Lane A (Jean):** 2D-first canvas, latency-masking choreography, private HUD, keyboard simulation (`1..4`, `Q1..Q3`, `Z`/`Backspace`).

Open contract questions are listed in `docs/07-open-questions-and-risks.md`; candidate evaluation is in `docs/11-audio-provider-evaluation.md`.
