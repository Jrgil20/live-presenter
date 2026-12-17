# MVP Roadmap and One-Afternoon Plan

Source: proposal §8.4, §11.1, §11.2, §11.3. Rules: `R-SC-03`, `R-SC-04`, `R-SC-07`.

## Full roadmap phases

| Phase | Goal | Exit criterion |
| --- | --- | --- |
| 1 — Automatic context transition core | Autonomous navigation of pre-compiled nodes driven by the speaker's discourse | Semantic synchrony validated before adding animation complexity |
| 2 — Audio pipeline and routing | Local segmentation, bilingual streaming ASR, lexical and contextual routing against the approved inventory | Live speech drives confirmed transitions and ambiguous speech leaves the stage unchanged |
| 3 — Automatic compiler from documents | Offline script ingesting Markdown/PDF, extracting nodes, generating `manifest.json`, pre-rendering assets, computing vectors | A script or document produces a ready manifest |

The one-afternoon MVP is a vertical slice of phases 1–2 using a hand-authored manifest (4 nodes + 3 Q&A cards), with phase 3 deferred.

## One-afternoon MVP (4 to 5 hours, Jean and Jesús)

Working style: use coding agents (Claude Code / OpenCode / agy) under human architectural supervision.

### First 20 minutes — shared contract

1. Review [`03-data-contracts.md`](./03-data-contracts.md) and [`examples/manifest.example.json`](../examples/manifest.example.json).
2. Verify the [resolved contract questions](./07-open-questions-and-risks.md) against version `0.3.0`. Replay partial and final `TRANSCRIPT_UPDATE` messages and the `ACTIVE_STATE_SYNC` feedback path.
3. Review the D3 candidate binding below before integrating. Keep the agreed wire format frozen unless both owners approve a contract change (R-SC-02, R-SC-03).

### Lane ownership

| Lane | Owner | Deliverables |
| --- | --- | --- |
| **A — Frontend 2.5D, choreography, HUD** | Jean (`jeanethS`) | 2.5D spatial graph; camera/card transitions with spring physics; `ANTICIPATING` private animation; live-build cascade; HUD control view (PIN, manual override, keyboard simulation `1..4` / `Q` / `Q1..Q3` / `Z` / `Backspace` as soon as A1 runs); `prefers-reduced-motion` |
| **B — Voice pipeline, semantic router, closed inventory** | Jesús (`Jrgil20`) | Dual-stream audio capture (`mic_presenter` isolation, optional push-to-talk `mic_qa`); streaming ASR with domain bias; two-lane router (`~400–800 ms` lexical + `~1.2–2.5 s` semantic with `HOLD`/`UNKNOWN`) via `RouterProvider`; no fixed pure-cosine thresholds; strict whitelist validation (Zero Unseen Flows); polarity filter; cooldowns |

Shared rule: do not edit the other lane's surfaces without agreement (`R-SC-04`). Both validate with `python3 scripts/check_contracts.py` before handing off.

### MVP decisions for review

D1–D6 below are roadmap labels. The [joint decision ledger](./10-ai-usage.md) uses separate IDs such as `D-06` for audio capture. These choices incorporate Jean’s review. Changes beyond the current contract still need Jesús’s review.

| Plan | Owner | Decision and acceptance check |
| --- | --- | --- |
| D1 · Events | Both | Use flat `type` messages from contract 0.3.0 (additive proposals over 0.2.0). Map internal `ADVANCE_NODE` to `GOTO_NODE` and “siguiente punto” to `REVEAL_STEP`. Reconcile partials and finals by `segment_id`. |
| D2 · Copilot and optional guided mode | Jean | Default to Copilot. Verbal advances preload privately and require confirmation. In guided mode only a step within the current node may advance after a visible, cancelable ~400 ms countdown. Topic jumps and Q&A cards always require confirmation. Intentional undo and manual controls remain immediate in both modes (R-RT-09). |
| D3 · Candidate and confirmed state | Both | The HUD owns the confirmed view. Bind each preview to a unique `candidate_id`, action, target, step if applicable and originating `state_version`. Accept once and reject replaced, canceled or stale proposals. A dismiss restores the underlying node and step. On reload the projector requests the last confirmed view. |
| D4 · Approval | Jean | Preview all nodes, animated reveals and cards with their facts, units, periods and sources. Block missing assets. Record `meta.approved`, `approved_by` and `approved_at`. Store a local SHA-256 fingerprint of the canonical inventory and referenced asset contents at approval. On load, recompute it and require fresh approval after any mismatch or missing record. |
| D5 · Audio and routing | Jesús | Follow ledger `D-06` and the implementation details below. Test providers on identical bilingual utterances. Prioritize correct suggestions and abstention. |
| D6 · Transport and timing | Both | WebSocket links Lane B to the HUD. Two same-origin windows on one computer use BroadcastChannel for `/hud` and `/stage`. Defer the phone. Keep manual controls available offline. Voice suggestions over 900 ms are acceptable if still relevant. Never expire or reject a suggestion solely at 900 ms. |

**D3 integration boundary.** Contract `0.3.0` keeps the node-jump `ANTICIPATING` shape (`candidate_node_id` + `confidence`) and adds optional zero-based `candidate_step_index` for remote `REVEAL_STEP` suggestions (`ADR-0008` / `D-08`, 2026-12-16). Preview identity and `state_version` stay local to the HUD; never infer a missing target. Lane A validates target/step against the whitelist and follows Accept-to-Advance; only the active node's next pending step in guided mode gets the visible ~400 ms countdown. Remote `mic_qa` Q&A card proposals remain deferred to a separate proposal. After a confirmed change, send `ACTIVE_STATE_SYNC` with an increasing version to Lane B. Private previews never reach the projector.

**D5 implementation baseline** (R-AU-01 through R-AU-07, R-RT-01 through R-RT-11, R-CI-02 and R-CI-03)

| Component | MVP implementation and check |
| --- | --- |
| Capture | Web Audio API and `getUserMedia` with isolated near-field `mic_presenter` and push-to-talk `mic_qa`. Require `echoCancellation: true` and `noiseSuppression: true` on both. Normalize to PCM16 mono at 16 kHz. Without the second mic use manual HUD Q&A only. |
| Segmentation | Keep the [TypeScript VAD](../apps/lane-b/src/audio/vad-segmenter.ts), short overlapping windows, bounded drop-oldest buffering and `LISTENING` with `rms_level`. Introduce a replaceable segmentation interface before evaluating Silero. Avoid 20 s chunks and a fixed 0.8 s silence timeout. |
| ASR | The first slice uses simulated ASR. Evaluate Deepgram Nova multilingual or equivalent streaming ASR behind [AsrProvider](../apps/lane-b/src/asr/asr-provider.ts). Pass `domain_context` and `glossary_bias` as `domainContext` and `glossaryBias`, plus `languageHint` (`es`, `en` or default `auto`). Never hard-code Spanish. Keep credentials off the client. |
| Lexical lane | Reuse [lexical matching](../apps/lane-b/src/router/lexical.ts), check negation and polarity, then preload for Accept-to-Advance. A corrected partial cannot cause a second transition. |
| Semantic lane | Require structured JSON through provider-independent `RouterProvider`. Validate its output. Abstain with `HOLD` or `UNKNOWN` on ambiguity and fail to `HOLD` on error. Never decide on cosine similarity alone. |
| Inventory | Use an in-memory JSON whitelist from the approved manifest for all four nodes, their steps and three cards. Validate every target. No vector database in the MVP. |
| Optional local adapter | Whisper or faster-whisper may use short overlapping windows with domain prompting after latency tests. Exclude batch faster-whisper small as the primary live ASR. |

**D6 measurement.** Report cue-to-suggestion separately for lexical and semantic routing, then confirmation-to-paint and local window sync. Keep the 400–800 ms lexical and 1.2–2.5 s semantic ranges as design targets. Test a valid suggestion delayed beyond 900 ms and one invalidated by undo during the same delay. Only the former may be accepted. Start the 1,200 ms cooldown after the transition completes.

### Implementation checklist

The time boxes are planning estimates. Task IDs indicate dependencies, not a required order between independent rows. Each owner records the check result in their PR. Coordinate edits to shared files through one writer at a time.

#### Shared setup (0–45 min)

| Task | Owner | Needs | Completion check |
| --- | --- | --- | --- |
| [ ] S1 · Verify shared baseline | Both | D1, D3 | Replay the 0.3.0 examples and run `python3 scripts/check_contracts.py`. Document any required wire extension before integrating affected actions. |
| [x] S2 · Bootstrap Lane A | Jean | S1 | Add React and strict TypeScript under `apps/lane-a` in the existing pnpm workspace. Share run and test commands. Coordinate lockfile edits with Jesús. |
| [ ] S3 · Approve demo content | Jean, both review | S1, D4 | Resolve the missing [example assets](../examples/manifest.example.json). Verify that changing a referenced image without changing its URL invalidates approval. (The four images exist and the invalidation is verified in `approval.test.ts`; review by both owners pending.) |

#### Parallel work (20–180 min)

Jean owns A1–A5. Jesús owns B1–B6. Jean can simulate from the [event sequence](../examples/ws-events.example.json) without a microphone. Jesús can prepare labeled transcript cases while S2 is underway. Run both paths against the same manifest.

| Task | Needs | Completion check |
| --- | --- | --- |
| [x] A1 · Jean · Stage and private HUD | S2 | Open two windows. Render the four topics and pending steps. Keep controls, transcript and candidate previews off the projector. (Verified 2026-12-16 in `apps/lane-a`: `Stage.test.tsx`, `Hud.test.tsx` and Chrome.) |
| [x] A2 · Manual navigation | A1 | Starting with keyboard simulation, test nodes 1–4, Q1–Q3, dismiss, pin, force and undo via button, Z and Backspace. Return from a card to the exact reveal. (Verified 2026-12-16 in `apps/lane-a`: `session.test.ts`, `keyboard.test.ts` and Chrome.) |
| [x] A3 · Confirmation | A2, D2, D3 | Verify only a local step can auto-advance. Simulate a partial correction and a late result after undo. Only the accepted target appears once. Test cancellation during the visible guided countdown. (Verified 2026-12-16 in `apps/lane-a`: `proposals.test.ts`, `hud-controller.test.ts` and simulated events.) |
| [x] A4 · Window sync | A2, D6 | Use BroadcastChannel on one computer. Reload the projector mid-card and recover the confirmed view without leaking the HUD. (Verified 2026-12-16 in `apps/lane-a`: `window-sync.test.ts` and Chrome.) |
| [ ] A5 · Animation and accessibility | A1, S3 | Preload assets. Exercise listening pulse, interruptible camera moves and staggered reveals. Check reduced motion and legibility on the target display (R-UI-01 through R-UI-06). (Everything except legibility on the target display is verified in Chrome.) |
| [x] B1 · Jesús · Label transcript cases | S1 | Include literal triggers, paraphrases, negation, mixed Spanish/English, rhetorical questions and unknown topics. Label expected actions and abstentions before tuning. (Verified in `apps/lane-b/src/router/labeled-corpus.ts` and `lexical-corpus.test.ts`.) |
| [x] B2 · Inventory gate | S1 | Check approved inventory and validate node, step bounds and card targets for manual and inferred actions. Reject an unknown ID and an out-of-range step without changing the display (R-CI-03). (Verified across `Whitelist`, `RouterEngine`, `QaRouter` and `TransitionTrace`.) |
| [x] B3 · Lexical routing | B1, B2, D2 | Replay partial and final transcripts. Reject “aún no veamos los números” and deduplicate repeated partials. Test a genuine undo and a quoted “volver atrás”. (Verified in `lexical.ts`, `router-engine.ts` and `lexical-corpus.test.ts`.) |
| [x] B4 · Semantic routing | B1, B2, D5 | Feed completed thoughts through `RouterProvider` with weighted context and local step preference. Verify a paraphrased jump and safe abstention on ambiguity or timeout (R-RT-01 through R-RT-11). (Verified across `RouterProvider` port, `CloudSemanticRouterProvider` Anthropic/OpenAI-compatible/Gemini adapters, `RouterEngine` and `cloud-router-provider.test.ts` with injected HTTP fakes; local loopback real-fetch/fail-safe probes recorded 2026-12-16 in `apps/lane-b/evidence/2026-12-16-semantic-router-local-probe.json`, `apps/lane-b/evidence/2026-12-16-gemini-local-probe.json`, and external `agy` simulation evidence `apps/lane-b/evidence/2026-12-16-agy-external-router-probe.json`; live cloud API-key latency check is post-MVP, not a minimal MVP blocker.) |
| [ ] B5 · Live audio | S1, D5 | Replace simulated input with actual capture and streaming ASR for the live check. Verify presenter isolation, optional push-to-talk Q&A and manual-only Q&A when the second mic is unavailable (R-AU-01 through R-AU-07). (Web Audio bridge, streaming/local ASR adapters including `GoogleCloudSttV2AsrProvider` with injectable gRPC boundary, server WebSocket header transport, `/ws/asr-proxy`, `/ws/session` and WAV replay harness verified with fakes and loopback integration tests; real WAV preflight/local simulated replay evidence recorded 2026-12-16 under `apps/lane-b/evidence/2026-12-16-real-wav-*`; physical mic capture is needed only if the MVP demo includes live voice; cloud ASR benchmark, real Google STT gRPC proxy and provider keys are post-MVP, not minimal MVP blockers.) |
| [x] B6 · Arbitration and trace | B3, B4, D6 | Replay the two delayed cases above and test competing results for one utterance. Check one action, post-transition cooldown, 8–10 s undo suppression and a chronological JSON trace of executed transitions only (R-SC-06). (Verified in `arbitrator.ts`, `transition-trace.ts` and `arbitration-trace.test.ts`.) |

#### Integration and rehearsal (180–300 min)

| Task | Owner | Needs | Completion check |
| --- | --- | --- | --- |
| [ ] I1 · Connect both lanes | Both | A3, A4, B5, B6 | Execute a live 1 → 4 → 2 jump. Compare the private candidate, confirmed public view and trace. Verify that HOLD changes nothing. (Deterministic local loopback protocol harness now covers HUD state sync, `/trace` order, `HOLD` abstention and undo/blacklist with evidence [`2026-12-16-i1-automated-verification.json`](../apps/lane-b/evidence/2026-12-16-i1-automated-verification.json); browser live 1 → 4 → 2 rehearsal remains pending.) |
| [ ] I2 · Rehearse an interruption | Jean presents, Jesús observes | I1, A5, S3 | Pause at `node_arch` / `step_arch_code`, show `qa_latency`, dismiss it and resume at the same step. Try an unsupported question. Repeat with ASR disconnected and keyboard controls. |
| [ ] I3 · Record results | Both | I2 | Use the [pilot criteria](./09-competitive-review.md#one-afternoon-evaluation). Report misses, false suggestions, public errors, recovery and latency by lane. Attach results to the PR and check off only demonstrated items below. |

**Minimal viable MVP scope note (2026-12-16):** the minimal viable MVP does **not** require a real-provider ASR benchmark (`D-07`), live real-key semantic `RouterProvider` validation, or Google Cloud STT V2/Gemini integration; those are post-MVP provider evaluation/tuning work and are not MVP blockers. The MVP minimal path uses the local simulated/loopback/`agy` evidence already committed. Remaining MVP work is product integration and rehearsal: I1–I3, contract open points in the Lane A spec, S3 content approval, A5 target-display/accessibility check, and physical mic capture only if the MVP demo includes live voice. `D-07` stays `Proposed`.

If live ASR is blocked, rehearse the same path with captured events and mark I1 and live audio checks pending. If time runs out, report a partial demo and carry forward unchecked items. A replay cannot establish microphone accuracy or live latency.

### Definition of done (MVP draft)

- [ ] Approved manifest with 4 topic nodes, 3 Q&A cards, `domain_context`, `glossary_bias` and the three §11.3 voice triggers.
- [x] Public screen renders nodes with 2D-first transitions (150–250 ms) and respects `prefers-reduced-motion`.
- [ ] `LISTENING` micro-pulse, private HUD `ANTICIPATING`, confirmed `TRANSITIONING` camera flight + staggered step reveal.
- [ ] `mic_presenter` voice drives node/step candidates; `HOLD`/`UNKNOWN` produces zero public change.
- [x] Accept-to-Advance confirmation works in HUD; guided mode only auto-reveals local steps after a visible, cancelable ~400 ms countdown.
- [ ] `UNDO_LAST_TRANSITION` works via `Z`/`Backspace`, HUD button and "volver atrás"; reverted node blacklisted 8–10 s.
- [ ] Q&A card shows via `mic_qa` push-to-talk or manual HUD trigger (`Q1..Q3`); off-inventory question never creates new visuals.
- [x] Non-whitelisted target is rejected.
- [x] Keyboard fallback (`1..4`, `Q1..Q3`, `Z`/`Backspace`) works with network/ASR disabled.
- [x] Public screen and HUD windows sync via `BroadcastChannel`.
- [ ] Trace array of executed `STATE_TRANSITION` events is saved to console/JSON.

## Deferred debt (do not pull into the afternoon)

- Automatic compiler from PDF/Markdown.
- `.pptx` / PDF export (and post-session linear reconstruction).
- Complex GLTF models or heavy shaders.
- 100% local SLM inference (keep `RouterProvider` swappable).
- Phone HUD over LAN until the next iteration.

## Post-MVP follow-ups

1. Phase 3 compiler from Markdown/PDF to manifest.
2. Trace export to `.pptx`/PDF rebuilding only what was shown.
3. Local offline `RouterProvider` implementation (NDA/offline venues).
4. Measured latency/FPS benchmarks and public technical write-up (attribution strategy, §9.2.5).
5. Provider evaluation/tuning: real AssemblyAI/Deepgram `D-07` benchmark with WER/precision/false-positive/cost evidence, live real-key semantic `RouterProvider` validation, Google Cloud STT V2 `chirp_3` gRPC proxy and Gemini live evaluation, and optional local `faster-whisper` worker.
