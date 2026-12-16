# MVP Roadmap and One-Afternoon Plan

Source: proposal §8.4, §11.1, §11.2, §11.3. Rules: `R-SC-03`, `R-SC-04`, `R-SC-07`.

## Full roadmap phases

| Phase | Goal | Exit criterion |
| --- | --- | --- |
| 1 — Automatic context transition core | Autonomous navigation of pre-compiled nodes driven by the speaker's discourse | Semantic synchrony validated before adding animation complexity |
| 2 — Audio pipeline + router with hysteresis | Silero VAD, incremental ASR (Deepgram Nova or local Whisper streaming), in-memory cosine over precomputed embeddings, events `LISTENING`, `ANTICIPATING`, `TRANSITIONING` wired to frontend | Live voice drives the canvas with stable transitions |
| 3 — Automatic compiler from documents | Offline script ingesting Markdown/PDF, extracting nodes, generating `manifest.json`, pre-rendering assets, computing vectors | A script or document produces a ready manifest |

The one-afternoon MVP is a vertical slice of phases 1–2 using a hand-authored manifest (4 nodes + 3 Q&A cards), with phase 3 deferred.

## One-afternoon MVP (4 to 5 hours, Jean and Jesús)

Working style: use coding agents (Claude Code / OpenCode / agy) under human architectural supervision.

### First 20 minutes — shared contract

1. Review [`03-data-contracts.md`](./03-data-contracts.md) and [`examples/manifest.example.json`](../examples/manifest.example.json).
2. Resolve the open contract questions that block coding ([`07-open-questions-and-risks.md`](./07-open-questions-and-risks.md) §3), especially trigger vs Accept-to-Advance precedence.
3. Freeze manifest + event contract (`R-SC-03`). Both lanes consume and emit exactly the four shared event families: `LISTENING`, `ANTICIPATING`, `GOTO_NODE` / `REVEAL_STEP` / `SHOW_QA_CARD`, `MANUAL_OVERRIDE`.

### Lane ownership

| Lane | Owner | Deliverables |
| --- | --- | --- |
| **A — Frontend 2.5D, choreography, HUD** | Jean (`jeanethS`) | 2.5D spatial graph; camera/card transitions with spring physics; `ANTICIPATING` private animation; live-build cascade; HUD control view (PIN, manual override, keyboard simulation `1..4` / `Q` / `Q1..Q3` / `Z` / `Backspace` as soon as A1 runs); `prefers-reduced-motion` |
| **B — Voice pipeline, semantic router, closed inventory** | Jesús (`Jrgil20`) | Dual-stream audio capture (`mic_presenter` isolation, optional push-to-talk `mic_qa`); streaming ASR with domain bias; two-lane router (`~400–800 ms` lexical + `~1.2–2.5 s` semantic with `HOLD`/`UNKNOWN`) via `RouterProvider`; no fixed pure-cosine thresholds; strict whitelist validation (Zero Unseen Flows); polarity filter; cooldowns |

Shared rule: do not edit the other lane's surfaces without agreement (`R-SC-04`). Both validate with `python3 scripts/check_contracts.py` before handing off.

### Decisions before implementation

Use the [decision register](./07-open-questions-and-risks.md#3-contract-inconsistencies-to-decide-before-coding) during the first 20 minutes. The recommendations below are pending joint review. The current rules and schemas apply until both owners agree to a change (R-SC-02). If a decision takes longer, keep the dependent integration task open and use the existing examples for isolated work.

| Decision | Lead | Recommendation to test | Blocks |
| --- | --- | --- | --- |
| D1 · Event vocabulary (C1–C3, C7) | Both | Keep flat `type` messages. Map internal `ADVANCE_NODE` to `GOTO_NODE` and use `REVEAL_STEP` for “siguiente punto”. Replay every event family before freezing. | S1 |
| D2 · Voice authority (C4) | Jean | Require confirmation even for lexical advances. Only guided mode may count down. Distinguish an intentional “volver atrás” from a quoted phrase before dispatching immediate undo (R-RT-09). | A3, B3 |
| D3 · Candidate identity and recovery | Both | Decide where confirmation lives. Current `ANTICIPATING` identifies a node only. Agree how the HUD binds a step or card to the reviewed proposal and rejects stale clicks. Test restoring the confirmed view after reload. If wire changes are needed, update ADR, schema, example and [contract](./03-data-contracts.md) together before freeze. | S1, A3, I1 |
| D4 · Evidence and approval (C6, C8) | Jean | Keep four nodes and three cards. Review each fact, unit, period and source with its visual. Decide how approval is invalidated when content changes. | S3, I2 |
| D5 · Providers and calibration (C5) | Jesús | Test bilingual streaming with glossary bias on the demo laptop. Choose ASR and a contextual classifier using the same labeled utterances. Never route by cosine alone. Keep provider credentials off the client. | B4, B5 |
| D6 · Transport and timing | Both | Distinguish router delivery from same-machine display sync (R-UI-08). Agree who owns confirmed state and when the 1,200 ms cooldown starts. Measure cue to suggestion and acceptance to paint separately. The 500–700 ms example cannot bound the semantic lane. | A4, B6, I1 |

### Implementation checklist

The time boxes are planning estimates. Task IDs indicate dependencies, not a required order between independent rows. Each owner records the check result in their PR. Coordinate edits to shared files through one writer at a time.

#### Shared setup (0–45 min)

| Task | Owner | Needs | Completion check |
| --- | --- | --- | --- |
| [ ] S1 · Freeze the contract | Both, Jesús records | D1, D3 | Record agreed answers in §3 of the decision register. Run `python3 scripts/check_contracts.py` and share the same baseline commit. |
| [ ] S2 · Bootstrap the runtime | Jean | S1 | Start a minimal React app with pnpm and strict TypeScript. Share the run and test commands. Jean owns package and lockfile edits during setup. |
| [ ] S3 · Prepare demo content | Jean, both review | S1, D4 | Resolve every asset URL locally. The [example manifest](../examples/manifest.example.json) references images absent from the repo. Supply approved assets or replace those references in the demo inventory. Verify all three cards before projection. |

#### Parallel work (20–180 min)

Jean owns A1–A5. Jesús owns B1–B6. Jean can simulate from the [event sequence](../examples/ws-events.example.json) without a microphone. Jesús can prepare labeled transcript cases while S2 is underway. Run both paths against the same manifest.

| Task | Needs | Completion check |
| --- | --- | --- |
| [ ] A1 · Jean · Stage and private HUD | S2 | Open two windows. Render the four topics and pending steps. Keep controls, transcript and candidate previews off the projector. |
| [ ] A2 · Manual navigation | A1 | Starting with keyboard simulation, test nodes 1–4, Q1–Q3, dismiss, pin, force and undo via button, Z and Backspace. Return from a card to the exact reveal. |
| [ ] A3 · Confirmation | A2, D2, D3 | Simulate a partial correction and a late result after undo. Only the accepted target appears once. Test cancellation during the visible guided countdown. |
| [ ] A4 · Window sync | A2, D6 | Use BroadcastChannel on one computer. Reload the projector mid-card and recover the confirmed view without leaking the HUD. |
| [ ] A5 · Animation and accessibility | A1, S3 | Preload assets. Exercise listening pulse, interruptible camera moves and staggered reveals. Check reduced motion and legibility on the target display (R-UI-01 through R-UI-06). |
| [ ] B1 · Jesús · Label transcript cases | S1 | Include literal triggers, paraphrases, negation, mixed Spanish/English, rhetorical questions and unknown topics. Label expected actions and abstentions before tuning. |
| [ ] B2 · Inventory gate | S2 | Check approved inventory and validate node, step bounds and card targets for manual and inferred actions. Reject an unknown ID and an out-of-range step without changing the display (R-CI-03). |
| [ ] B3 · Lexical routing | B1, B2, D2 | Replay partial and final transcripts. Reject “aún no veamos los números” and deduplicate repeated partials. Test a genuine undo and a quoted “volver atrás”. |
| [ ] B4 · Semantic routing | B1, B2, D5 | Feed completed thoughts through `RouterProvider` with weighted context and local step preference. Verify a paraphrased jump and safe abstention on ambiguity or timeout (R-RT-01 through R-RT-11). |
| [ ] B5 · Live audio | S2, D5 | Enable echo cancellation, noise suppression, local VAD and glossary-biased ASR. Verify presenter isolation, optional push-to-talk Q&A and manual-only Q&A when the second mic is unavailable (R-AU-01 through R-AU-07). |
| [ ] B6 · Arbitration and trace | B3, B4, D6 | Replay competing results for one utterance. Check one action, post-transition cooldown, 8–10 s undo suppression and a chronological JSON trace of executed transitions only (R-SC-06). |

#### Integration and rehearsal (180–300 min)

| Task | Owner | Needs | Completion check |
| --- | --- | --- | --- |
| [ ] I1 · Connect both lanes | Both | A3, A4, B5, B6 | Execute a live 1 → 4 → 2 jump. Compare the private candidate, confirmed public view and trace. Verify that HOLD changes nothing. |
| [ ] I2 · Rehearse an interruption | Jean presents, Jesús observes | I1, A5, S3 | Pause at `node_arch` / `step_arch_code`, show `qa_latency`, dismiss it and resume at the same step. Try an unsupported question. Repeat with ASR disconnected and keyboard controls. |
| [ ] I3 · Record results | Both | I2 | Use the [pilot criteria](./09-competitive-review.md#one-afternoon-evaluation). Report misses, false suggestions, public errors, recovery and latency by lane. Attach results to the PR and check off only demonstrated items below. |

If live ASR is blocked, rehearse the same path with captured events and mark I1 and live audio checks pending. If time runs out, report a partial demo and carry forward unchecked items. A replay cannot establish microphone accuracy or live latency.

### Definition of done (MVP draft)

- [ ] Approved manifest with 4 topic nodes, 3 Q&A cards, `domain_context`, `glossary_bias` and the three §11.3 voice triggers.
- [ ] Public screen renders nodes with 2D-first transitions (150–250 ms) and respects `prefers-reduced-motion`.
- [ ] `LISTENING` micro-pulse, private HUD `ANTICIPATING`, confirmed `TRANSITIONING` camera flight + staggered step reveal.
- [ ] `mic_presenter` voice drives node/step candidates; `HOLD`/`UNKNOWN` produces zero public change.
- [ ] Accept-to-Advance confirmation works in HUD; guided-lane auto-advance uses visible ~400 ms countdown.
- [ ] `UNDO_LAST_TRANSITION` works via `Z`/`Backspace`, HUD button and "volver atrás"; reverted node blacklisted 8–10 s.
- [ ] Q&A card shows via `mic_qa` push-to-talk or manual HUD trigger (`Q1..Q3`); off-inventory question never creates new visuals.
- [ ] Non-whitelisted target is rejected.
- [ ] Keyboard fallback (`1..4`, `Q1..Q3`, `Z`/`Backspace`) works with network/ASR disabled.
- [ ] Public screen and HUD windows sync via `BroadcastChannel`.
- [ ] Trace array of executed `STATE_TRANSITION` events is saved to console/JSON.

## Deferred debt (do not pull into the afternoon)

- Automatic compiler from PDF/Markdown.
- `.pptx` / PDF export (and post-session linear reconstruction).
- Complex GLTF models or heavy shaders.
- 100% local SLM inference (keep `RouterProvider` swappable).
- Phone HUD over LAN if time runs out (same-machine HUD comes first).

## Post-MVP follow-ups

1. Phase 3 compiler from Markdown/PDF to manifest.
2. Trace export to `.pptx`/PDF rebuilding only what was shown.
3. Local offline `RouterProvider` implementation (NDA/offline venues).
4. Measured latency/FPS benchmarks and public technical write-up (attribution strategy, §9.2.5).
