# Status

**Date:** 2026-12-16

Contracts `0.2.0` and both lane slices are implemented. The **minimal viable MVP** scope is defined: Lane A provides the stage/HUD with 15 templates, keyboard controls and simulated voice events; Lane B provides audio/ASR/router plus `/ws/session`, `/ws/asr-proxy`, `/health` and `/trace`; the HUD forwards executed transitions to Lane B's `/trace`. A deterministic local loopback harness now verifies HUD state sync, `/trace` order, `HOLD` abstention and undo/blacklist behavior (`apps/lane-b/evidence/2026-12-16-i1-automated-verification.json`). Browser/human rehearsal and the remaining open contract decisions are still pending.

## Done

- Agent guide (`AGENTS.md`) with symlinked tool entry points.
- Rules split by concern with stable `R-*` IDs (`rules/`).
- Structured docs (`docs/01`–`11`) and Proposed ADRs (`docs/adr/`).
- Working JSON Schemas `0.2.0` for manifest and WebSocket events (`schemas/`) plus `scripts/check_contracts.py` (204 checks).
- Joint decisions `D-01`–`D-06` in `docs/10-ai-usage.md`; proposed `D-07` and provider evaluation protocol in `docs/11-audio-provider-evaluation.md`.
- Shared contracts package `@live-presenter/contracts` (`packages/contracts/`): `WsEvent`, manifest types and `createWhitelist`; Lane A and Lane B import it directly with wire behavior `0.2.0` unchanged.
- Lane A (`apps/lane-a/`, 293 Vitest tests, build OK): stage + private HUD, 15 templates with WebGL objects and flat fallback, keyboard controls (`1..4`, `Q1..Q3`, `Z`/`Backspace`, `P`, arrows, Enter/Esc), Accept-to-Advance and guided 400 ms countdown, `BroadcastChannel` sync with reload recovery, approval gate hashing manifest/assets, whitelist/session guards, hardened inbound frame validation (`Object.hasOwn`) and template selection, and executed-transition forwarding to Lane B `/trace`.
- Lane B (`apps/lane-b/`, 87 `node:test` tests): audio capture abstractions, Web Audio/MediaStream bridge with mandatory echo/noise constraints, VAD/segmenter, PCM16 WAV codec/preflight/replay harness, `AsrProvider` adapters (simulated, AssemblyAI, Deepgram, Google Cloud STT V2 boundary, optional local Whisper port), router stability (`RouterEngine`, lexical/semantic, arbitrator, trace), cloud/Gemini env routes, server-side `/ws/asr-proxy` + `/ws/session` + `/health` + `/trace`, automated I1 loopback protocol harness, and local evidence under `apps/lane-b/evidence/`.
- Shared contracts (`packages/contracts/`, 2 `node:test` tests): `@live-presenter/contracts` with `WsEvent`/manifest types and `createWhitelist`.
- Reference manifest with 4 nodes + 3 Q&A cards and an event sequence example (`examples/`), with the four demo images in `apps/lane-a/public/assets/`.
- Automated I1 loopback evidence (`apps/lane-b/evidence/2026-12-16-i1-automated-verification.json`): HUD state sync, `/trace` order, `HOLD` with no public candidate/trace entry, immediate undo during cooldown and 8–10 s node blacklist. Browser live 1→4→2 rehearsal and human I3 pilot sign-off remain pending.
- Minimal-MVP evidence: local WAV preflight/simulated replay, local loopback semantic probes and `agy` external CLI simulation; real provider benchmarks and Google live integrations are post-MVP.

## Next step (minimal viable MVP)

- **Both:** resolve the remaining open points in the [Lane A spec](./odd/tasks/lane-a-stage-hud.md#open-with-jesús) — additive contract extension for remote `REVEAL_STEP`/`SHOW_QA_CARD` proposals, microphone capture ownership, and template storage decision — then connect lanes end-to-end (`I1`) using `VITE_LANE_B_URL`, verify `HOLD` changes nothing, rehearse interruption (`I2`) and record pilot results (`I3`).
- **Lane A (Jean):** complete target projector/display and accessibility check (`A5`), and final look review of the 15 templates.
- **Both:** approve demo content jointly (`S3`); validate physical microphone/PTT capture only if the MVP demo includes live voice.
- **Post-MVP (not MVP blockers):** real AssemblyAI/Deepgram `D-07` benchmark with WER/precision/false-positive/cost evidence, live real-key semantic `RouterProvider` validation, Google Cloud STT V2 gRPC proxy and Gemini live evaluation, optional local `faster-whisper` worker.

Open contract questions are listed in `docs/07-open-questions-and-risks.md` and the Lane A spec; provider evaluation is in `docs/11-audio-provider-evaluation.md`.

**Next-chat handoff:** see [`odd/tasks/minimal-mvp-handoff.md`](./odd/tasks/minimal-mvp-handoff.md) for what is already done (do not redo), human decisions needed, agent-suitable next tasks and recommended order.
