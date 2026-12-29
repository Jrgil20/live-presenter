# Minimal MVP handoff — continuation notes

**Date:** 2026-12-29
**Repo:** `jeanethS/live-presenter` (`main`; fork `Jrgil20/live-presenter` carries Lane B raw-PCM + RunPod seams on `main`)
**Scope:** minimal viable MVP only. Real provider benchmarks (`D-07`), live real-key semantic validation and Google Cloud STT V2/Gemini integrations are **post-MVP** and not blockers. See [`docs/06-mvp-roadmap.md`](../../docs/06-mvp-roadmap.md) and [`docs/11-audio-provider-evaluation.md`](../../docs/11-audio-provider-evaluation.md).

## Current verified state

- Both lane slices remain implemented on `main`; contract `0.3.0` stays frozen/additive (`R-SC-02`, `R-SC-04`).
- Verification baseline: `python3 scripts/check_contracts.py`, `pnpm -r typecheck`, `pnpm -r test` (contracts 2 + Lane A 372 + Lane B 121 = 495 tests), `pnpm --filter @live-presenter/lane-a build` (non-blocking chunk-size warning only), and `pnpm --filter @live-presenter/lane-b verify-i1 -- --out evidence/2026-12-16-i1-automated-verification.json` (4/4 checks).
- Working contract **`0.3.0`** (`ADR-0008` / `D-08`): optional zero-based `candidate_step_index` in `ANTICIPATING` for private remote `REVEAL_STEP` proposals; node-only jump shape from `0.2.0` unchanged; remote `mic_qa` card proposals deferred to a separate proposal.
- Shared types and whitelist live in `@live-presenter/contracts` (`packages/contracts/`).
- Automated I1 loopback evidence (`apps/lane-b/evidence/2026-12-16-i1-automated-verification.json`) covers HUD state sync, `/trace` order, `HOLD` abstention, immediate undo and 8–10 s blacklist (contract `0.3.0`). Browser/display rehearsal and human I3 pilot sign-off remain pending.
- Live RunPod smoke validation (2026-12-29) covers the Whisper ASR and vLLM router seams against real GPU Pods, since terminated ([evidence](../../apps/lane-b/evidence/2026-12-29-live-runpod-validation.md)). It is not a `D-07` benchmark.

## Already done — do not redo

- Provider/local evidence flow (WAV preflight, simulated replays, `openai-compatible`/`gemini` loopback probes, `agy` external CLI simulation evidence) and scope docs marking benchmarks/router/Google as post-MVP.
- PR #3 and PR #4 reviewed, approved and merged; post-merge conflicts in `docs/10-ai-usage.md` resolved.
- HUD → Lane B trace forwarding (`LaneBLink.sendTrace`) and `active_step_index` contract documentation.
- `packages/contracts` migration (`D-04`): shared types/whitelist extracted, both lanes import `@live-presenter/contracts`, no wire regression.
- Lane A review follow-ups: `Object.hasOwn` frame-shape validation, template ID validation before persistence/publication/load, lightweight template ID list, HOLD/private-candidate unchanged-view test.
- Automated I1 loopback harness `verify-i1` and evidence; no browser/latency claims.
- Approved additive contract extension (`ADR-0008` / `D-08`, contract `0.3.0`): schema/examples/`docs/03`/ADR-0005/ADR-0008 in sync; Lane B emits `candidate_step_index` step proposals (`"siguiente punto"`, semantic `REVEAL_STEP`); Lane A validates shape/whitelist/active-node/step-bounds/open-card/version/confidence and applies Accept-to-Advance/guided countdown only for the active node's next pending step; tests in both lanes.
- Lane B raw-PCM `/ws/session` audio fix & RunPod-ready adapters (2026-12-29): `AudioAsrPipeline` forwards gapless raw PCM16 (`audioInputMode = "raw-pcm"`) to streaming cloud ASR and `LocalWhisperAsrProvider` while keeping VAD for `LISTENING` pulses; `VadSegmenter` supports `preRollFrames` and `preserveIntraSpeechSilence`; `LocalWhisperAsrProvider` finalizes full utterances with optional `emitPartials: false` and `idleFlushMs`; added zero-dependency `OpenAiWhisperTranscriber` (`/audio/transcriptions`), centralized `createAsrProviderFromEnv` (`scripted`, `whisper`, `openai-whisper`, `runpod-whisper`), `ROUTER_PROVIDER=runpod|vllm` + `ROUTER_JSON_MODE=false` + `<think>` stripping, bounded server context (`8` sentences), `/ws/session` disconnect audio flush, and `QA_ASR_ENABLED=1` wiring (`apps/lane-b/test/runpod-and-raw-audio.test.ts`).
- Live RunPod smoke test of those adapters (2026-12-29): three takes through `runpod-whisper` and six router utterances through `ROUTER_PROVIDER=vllm`. `faster-whisper-small` hallucinated on some segments and `Qwen2.5-3B-Instruct` was unreliable for routing, so evaluate other models before relying on either. Still not exercised live: the keyed RunPod queue gateway and `/ws/session` with live ASR.
- Closing documentation: README/STATUS/docs/02/docs/05/docs/06/docs/10/docs/11/ADR/spec/handoff updates and AI usage reports under [`ai-usage/`](../../ai-usage/INDEX.md). Code-splitting reviewed: `World` is already lazy; templates stay synchronous for pre-mount (`R-UI-06`), warning left non-blocking.

- Lane A usability pass (2026-12-29): landing page at `/`, stage waiting state, template list loading/failure feedback, voice alert only on a real loss or failed connection, sticky approval bar, favicon, and HUD focus/overflow fixes. No contract or Lane B change ([report](../../ai-usage/2026-12-29-lane-a-usability-flows.md)).
- Lane A usability follow-ups (2026-12-29): second-HUD warning, undo history across reloads, read-only content review, stage link, keyboard-focus hint, notice expiry, reduced-motion countdown, keyboard focus fixes, template list retry and root `engines`. No contract or Lane B change ([report](../../ai-usage/2026-12-29-lane-a-usability-followups.md)). Jean's Lane A review is pending.
- Lane A final usability touches (2026-12-29): a second HUD starts passive instead of taking the stage, the 9 s undo block survives a reload, and retrying missing files keeps keyboard focus. No contract or Lane B change ([report](../../ai-usage/2026-12-29-lane-a-usability-final.md)). Jean's Lane A review is pending.

## Decisions needed from humans (do not invent)

1. **Remote `mic_qa` card proposals:** `ADR-0008` covers step proposals via `candidate_step_index` in `0.3.0`; remote Q&A card proposals from `mic_qa` remain for a separate additive proposal.
2. **Microphone capture ownership:** decide whether Lane A browser captures PCM16 and streams to Lane B `/ws/session`, or a proxy/local bridge does. Physical microphone/PTT validation is human/hardware-only.
3. **Template storage:** browser `localStorage` only (current) vs travel with the talk/manifest/approval.
4. **S3 content approval:** both owners review/approve the demo manifest + 4 images (images exist and hash invalidation is tested).
5. **A5/manual validation:** target projector/display legibility, screen reader, final look review, two physical displays, and I2 live interruption rehearsal / I3 pilot judgment.

Remote step proposal extension is resolved (`ADR-0008` / `D-08`, approved 2026-12-16).

## Agent-suitable next tasks

1. **Wire browser capture after microphone decision:** connect Lane A HUD capture to Lane B `WsAudioClient`/`/ws/session` (or agreed bridge) with role isolation (`mic_presenter` vs `mic_qa` PTT), mandatory `echoCancellation`/`noiseSuppression`, local tests/fakes; mark physical mic test as manual pending. Keep contract `0.3.0` additive if any wire change is needed (`R-SC-02`).
2. **Template storage after decision:** if moving beyond `localStorage`, update schema + example + `docs/03` + approval fingerprint/docs and tests in both lanes in one commit.
3. **Browser/display I1/I2/I3 rehearsal:** run live 1→4→2 jump against real Lane B using `VITE_LANE_B_URL`, verify `HOLD` leaves the public screen unchanged, rehearse interruption at `node_arch`/`step_arch_code` with `qa_latency`, and record pilot results with human sign-off. Do not claim unmeasured latency/FPS/WER.
4. **Human-only validation and content approval:** S3 demo manifest + 4 images, A5 target projector/display/screen reader/final look, physical mic/PTT only if the MVP demo includes live voice.
5. **Docs maintenance after next tasks:** update `STATUS.md`, this handoff, `docs/06`/`docs/10`, and `ai-usage/`; keep repository artifacts in English and preserve frozen/additive contract discipline.

## Commands

```bash
python3 scripts/check_contracts.py
pnpm -r typecheck
pnpm -r test
pnpm --filter @live-presenter/lane-a build
pnpm --filter @live-presenter/lane-b verify-i1 -- --out evidence/2026-12-16-i1-automated-verification.json
pnpm --filter @live-presenter/lane-b replay -- --smoke --format console
pnpm --filter @live-presenter/lane-b proxy
```
