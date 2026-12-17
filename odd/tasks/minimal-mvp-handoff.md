# Minimal MVP handoff — next chat

**Date:** 2026-12-16
**Repo:** `jeanethS/live-presenter` (main)
**Scope:** minimal viable MVP only. Real provider benchmarks (`D-07`), live real-key semantic validation and Google Cloud STT V2/Gemini integrations are **post-MVP** and not blockers. See [`docs/06-mvp-roadmap.md`](../../docs/06-mvp-roadmap.md) and [`docs/11-audio-provider-evaluation.md`](../../docs/11-audio-provider-evaluation.md).

## Current verified state

- Both lanes are merged on `main`:
  - **Lane A** (`apps/lane-a/`): stage + private HUD, 15 templates with WebGL objects/flat fallback, keyboard/simulated voice flow, Accept-to-Advance + guided 400 ms countdown, `BroadcastChannel` sync/reload recovery, approval gate fingerprint, whitelist/session guards and executed-transition forwarding to Lane B `/trace`.
  - **Lane B** (`apps/lane-b/`): audio capture abstractions, Web Audio/MediaStream bridge, VAD/segmenter, WAV preflight/replay harness, ASR adapters (simulated, AssemblyAI, Deepgram, Google Cloud STT V2 boundary, local Whisper port), lexical/semantic router + arbitrator/trace, cloud/Gemini env routes, localhost WS server (`/ws/session`, `/ws/asr-proxy`, `/health`, `/trace`) and local evidence under `apps/lane-b/evidence/`.
- Verification baseline: `python3 scripts/check_contracts.py` (193 checks), `pnpm -r typecheck`, `pnpm -r test` (Lane A 288 + Lane B 86), `pnpm --filter @live-presenter/lane-a build` (non-blocking chunk-size warning only).
- Contract `0.2.0` is frozen; do not change it without the joint decision below.

## Already done — do not redo

- Provider/local evidence flow (WAV preflight, simulated replays, `openai-compatible`/`gemini` loopback probes, `agy` external CLI simulation evidence) and scope docs saying benchmarks/router/Google are post-MVP.
- PR #3 and PR #4 reviewed, approved and merged; post-merge conflicts in `docs/10-ai-usage.md` resolved.
- HUD → Lane B trace forwarding: `LaneBLink.sendTrace` sends executed `GOTO_NODE`/`REVEAL_STEP`/`SHOW_QA_CARD` while online (not replayed on reconnect); pin/dismiss/undo do not add trace events. Tests cover link behavior and controller order (`apps/lane-a/src/live/link.test.ts`, `apps/lane-a/src/app/hud-controller.test.ts`).
- `active_step_index` semantics documented in [`docs/03-data-contracts.md`](../../docs/03-data-contracts.md); open points 1 and 4 marked resolved in [`odd/tasks/lane-a-stage-hud.md`](./lane-a-stage-hud.md).

## Decisions needed from humans (do not invent)

1. **Remote step/card proposals:** approve an additive contract extension for `REVEAL_STEP` and `SHOW_QA_CARD` suggestions reaching the HUD (today only node jumps via `ANTICIPATING` and `UNDO_LAST_TRANSITION` reach it; `"siguiente punto"` and `mic_qa` are not HUD suggestions). Any change requires schema + examples + `docs/03` in one commit (`R-SC-02`) and both lane owners.
2. **Microphone capture ownership:** decide whether Lane A browser captures PCM16 and streams to Lane B `/ws/session`, or a proxy/local bridge does. Physical microphone/PTT validation is human/hardware-only.
3. **Template storage:** browser `localStorage` only (current) vs travel with the talk/manifest/approval.
4. **S3 content approval:** both owners review/approve the demo manifest + 4 images (images exist and hash invalidation is tested).
5. **A5/manual validation:** target projector/display legibility, screen reader, final look review, two physical displays, and I2 live interruption rehearsal/pilot judgment (I3).

## Agent-suitable next tasks (best for a coding agent)

These are deterministic, testable in-repo tasks for the next coding-agent chat after the relevant human decision is available:

1. **Create `packages/contracts` and migrate shared types/whitelist imports** (D-04): move `contracts` types and whitelist exports out of Lane A's re-export from Lane B, update imports/tests/configs, keep contract `0.2.0` wire behavior unchanged. Run full Lane A+B typecheck/tests/build and contracts.
2. **Implement the approved additive remote step/card proposal extension** end-to-end: schema + examples + `docs/03` in one commit, Lane B emitting the new proposal payloads (including `"siguiente punto"` and `mic_qa` mapping rules), Lane A `inbound`/`proposals` accepting them with whitelist/version/confidence checks, Accept-to-Advance/guided countdown behavior, and tests on both lanes.
3. **Wire browser capture path after decision:** connect Lane A HUD capture to Lane B `WsAudioClient`/`/ws/session` (or agreed bridge) with role isolation (`mic_presenter` vs `mic_qa` PTT), mandatory `echoCancellation`/`noiseSuppression`, local tests/fakes; mark physical mic test as manual pending.
4. **Automated I1/I3 verification harness:** extend loopback/browser tests to exercise HUD↔Lane B state sync + `/trace` ordering, `HOLD` leaves public view unchanged, undo/blacklist, and capture results in an evidence file; leave human pilot sign-off for I3.
5. **Review follow-ups (non-blocking):** `Object.hasOwn` in `apps/lane-a/src/live/inbound.ts` shape validation; validate template IDs in `HudController.setTemplate` before persisting/publishing; consider code-splitting `World`/`templates` chunks.
6. **Docs maintenance:** update `STATUS.md`, `odd/tasks/lane-a-stage-hud.md`, `docs/06`/`docs/10` when the above land; keep artifacts in English and never claim unmeasured latency/WER/cost.

## Recommended order for the next chat

1. Ask the human for the four decisions above (especially remote proposal extension + mic ownership); record decisions in `docs/10-ai-usage.md` / spec before contract edits.
2. Do `packages/contracts` migration if desired (no product decision needed) and run full verification.
3. Implement the approved extension and browser capture wiring with tests.
4. Run loopback/browser rehearsal I1 + record automated evidence; hand off only human A5/S3/physical mic/pilot checks.

## Commands

```bash
python3 scripts/check_contracts.py
pnpm -r typecheck
pnpm -r test
pnpm --filter @live-presenter/lane-a build
pnpm --filter @live-presenter/lane-b replay -- --smoke --format console
pnpm --filter @live-presenter/lane-b proxy
```
