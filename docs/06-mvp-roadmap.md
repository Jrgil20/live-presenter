# MVP Roadmap and One-Afternoon Plan

Source: proposal §8.4, §11.1, §11.2, §11.3. Rules: `R-SC-03`, `R-SC-04`, `R-SC-07`.

## Full roadmap phases

| Phase | Goal | Exit criterion |
| --- | --- | --- |
| 1 — Automatic context transition core | Autonomous navigation of pre-compiled nodes driven by the speaker's discourse | Semantic synchrony validated before adding animation complexity |
| 2 — Audio pipeline + router with hysteresis | Silero VAD, incremental ASR (Deepgram Nova or local Whisper streaming), in-memory cosine over precomputed embeddings, events `LISTENING`, `ANTICIPATING`, `TRANSITIONING` wired to frontend | Live voice drives the canvas with stable transitions |
| 3 — Automatic compiler from documents | Offline script ingesting Markdown/PDF, extracting nodes, generating `manifest.json`, pre-rendering assets, computing vectors | A script or document produces a ready manifest |

The one-afternoon MVP is a vertical slice of phases 1–2 using a hand-authored manifest (4 nodes + 3 Q&A cards), with phase 3 deferred.

## One-afternoon MVP (~4–5 hours, Jesús + Jean)

Working style: use coding agents (Claude Code / OpenCode / agy) under human architectural supervision.

### First 20 minutes — shared contract

1. Review [`03-data-contracts.md`](./03-data-contracts.md) and [`examples/manifest.example.json`](../examples/manifest.example.json).
2. Resolve the open contract questions that block coding ([`07-open-questions-and-risks.md`](./07-open-questions-and-risks.md) §3), especially trigger vs Accept-to-Advance precedence.
3. Freeze manifest + event contract (`R-SC-03`). Both lanes consume and emit exactly the four shared event families: `LISTENING`, `ANTICIPATING`, `GOTO_NODE` / `REVEAL_STEP` / `SHOW_QA_CARD`, `MANUAL_OVERRIDE`.

### Lane split — no stepping on each other's code

| Lane | Owner | Deliverables |
| --- | --- | --- |
| **A — Frontend 2.5D, choreography, HUD** | Jean (`jeanethS`) | 2.5D spatial graph; camera/card transitions with spring physics; `ANTICIPATING` private animation; live-build cascade; HUD control view (PIN, manual override, keyboard simulation `1..4` / `Q` / `Q1..Q3` / `Z` / `Backspace` from minute 30); `prefers-reduced-motion` |
| **B — Voice pipeline, semantic router, closed inventory** | Jesús (`Jrgil20`) | Dual-stream audio capture (`mic_presenter` isolation, optional push-to-talk `mic_qa`); streaming ASR with domain bias; two-lane router (`~400–800 ms` lexical + `~1.2–2.5 s` semantic with `HOLD`/`UNKNOWN`) via `RouterProvider`; no fixed pure-cosine thresholds; strict whitelist validation (Zero Unseen Flows); polarity filter; cooldowns |

Shared rule: do not edit the other lane's surfaces without agreement (`R-SC-04`). Both validate with `python3 scripts/check_contracts.py` before handing off.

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
