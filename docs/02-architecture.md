# Architecture

Source: proposal §3, §6, §7, §8.2, §10.2, §11.3. Rules: [`rules/`](../rules/README.md).

## Two times

| Phase | When | What happens |
| --- | --- | --- |
| **Compile time (offline)** | Before the talk | Ingest script, docs and expected audience/jury questions; build **scene manifest** (`manifest.json`) with topic nodes, spatial coordinates, revealable steps and Q&A cards; embed all nodes and Q&A patterns; pre-render visual assets; speaker approves 100% of inventory |
| **Run time (live)** | During the talk | Capture isolated audio streams; transcribe with domain bias; route intent in two lanes; validate every target against the manifest whitelist; emit JSON events to the renderer + HUD; append executed transitions to the trace log |

```text
OFFLINE (compile time)                          LIVE (run time)
┌────────────────────────────┐                  ┌─────────────────────┐
│ script / docs / Q&A notes  │                  │ mic_presenter (VAD) │      mic_qa (optional, PTT)
│          │                 │                  └─────────┬───────────┘               │
│          ▼                 │                            ▼                           ▼
│ manifest.json + embeddings │                  streaming ASR + domain bias      Q&A match (qa_bank)
│ (nodes, steps, qa_bank)    │                            │                           │
│ whitelist assets           │                            ▼                           │
└──────────┬─────────────────┘                  two-lane router:             off-inventory?
           │                                    lexical 400-800 ms                 │
           │                                    semantic 1.2-2.5 s                  ▼
           │                                    (HOLD / UNKNOWN abstention)   HUD suggestion or
           │                                            │                     pre-approved fallback
           │                                            ▼
           │                                    whitelist gate (R-CI-03)
           │                                            │
           │                                            ▼
           └──────────────────────────────────► state bus (JSON events)
                                                        │
                              ┌─────────────────────────┴─────────────────────┐
                              ▼                                               ▼
                    public screen (2D-first 2.5D)                   speaker HUD (private)
                    serene, live-build reveals                      transcript, candidate preview,
                    transitions only on confirmation                PIN/FORCE/UNDO, phone via LAN
                              │                                               │
                              └──────────── BroadcastChannel (<5 ms) ─────────┘
```

## Layers

| Layer | Responsibility | Suggested approach |
| --- | --- | --- |
| Streaming audio ingestion | Isolated dual-stream capture: `mic_presenter` (speaker voice for node/step navigation) and optional `mic_qa` (push-to-talk for questions); no room diarization | Whisper streaming / Deepgram Nova + local VAD (Silero). Manual HUD Q&A trigger when no `mic_qa` |
| Semantic routing engine | Two lanes: fast lexical (~400–800 ms) for direct triggers and semantic lane (~1.2–2.5 s) with `HOLD`/`UNKNOWN` state | Lightweight embeddings + fast SLM/LLM with structured output. `RouterProvider` interface ready for fast API in MVP or local offline inference later |
| State graph & knowledge base | Store topic nodes, visual assets and Q&A fragments | In-memory state graph + vector search (pgvector / Qdrant local) |
| Dynamic rendering engine | Fluid transitions, adaptive layout, live-build effect | Web app (React + Framer Motion / View Transitions API / Canvas) driven by WebSockets |
| Pre-generation / on-demand | Pre-render images, charts and cards before the session (fallback in live) | Async offline pipeline + local cache of images and UI components |

## Audio architecture

- **`mic_presenter`** is the near speaker microphone and the only source for node/step navigation. Rhetorical questions on this stream are ignored (`R-AU-01`).
- **`mic_qa`** is at most one optional handheld/push-to-talk audience microphone routed exclusively to the `qa_bank` (`R-AU-02`). Without it, Q&A is triggered from the HUD (`R-AU-03`).
- No room diarization, no second presenter stream, no voice cloning in the MVP.
- Capture requests `echoCancellation: true` and `noiseSuppression: true` (`R-AU-04`, §11.3).
- **ASR bias:** incremental low-latency transcription with keyphrase prompting / vocabulary boosting injecting `meta.glossary_bias` and key entities. Supports Spanish/English code-switching natively (`R-AU-05`).
- **VAD:** local voice-activity detection emits `AUDIO_VAD_STATE` (`type: "LISTENING"`, `rms_level`) during the 0–150 ms window (`R-AU-06`).
- **Provider posture (`D-06`):** `AsrProvider` stays provider-agnostic and the MVP primary ASR is a streaming multilingual provider with domain bias (`domain_context`, `glossary_bias`) and partial/final frames sharing `segment_id` (`TRANSCRIPT_UPDATE`). The previous `faster-whisper small` batch PoC is not the live primary; a local `faster-whisper` adapter is optional only with short overlapping windows, domain prompt and measured latency. Capture uses near-field `mic_presenter` plus PTT `mic_qa` with mandatory echo/noise constraints; VAD/chunking uses fast local VAD, short overlapping windows and bounded drop-oldest buffers (no blocking back-pressure or 20 s chunks). Candidate matrix and bilingual evaluation protocol: [`11-audio-provider-evaluation.md`](./11-audio-provider-evaluation.md).

## Router architecture

Decoupled from the renderer through the state bus and from model choice through `RouterProvider`. Two lanes assume realistic speech arithmetic (2–3 sentences take 8–14 s):

- **Fast lexical lane (~400–800 ms):** partial transcripts, exact/direct trigger matches (`voice_triggers`, node and step `trigger_phrases`).
- **Contextual semantic lane (~1.2–2.5 s):** contextual classification or cross-encoder/SLM re-ranking over the last complete thought unit; ternary output with explicit `HOLD`/`UNKNOWN` abstention.

Full behaviour, cooldowns, polarity filter and Accept-to-Advance: [`04-router-rules.md`](./04-router-rules.md) and [`rules/router-stability.md`](../rules/router-stability.md).

## Closed inventory gate

The router never talks to the renderer directly. A whitelist gate validates every target id and step index against the loaded manifest before emitting a transition event (`R-CI-03`). Off-inventory questions stay off the public screen (`R-CI-04`). See [`rules/closed-inventory.md`](../rules/closed-inventory.md).

## Visual architecture (2D-first / 2.5D)

To guarantee stable 60 FPS on any laptop without overheating or HDMI scaling stalls, the interface is **2D-first**: React + Framer Motion with 150–250 ms transitions and `prefers-reduced-motion` support. WebGL/R3F is an optional aesthetic layer (`R-UI-03`, `R-UI-04`).

| Layer | Content |
| --- | --- |
| **Base** | Optional living background and node network in R3F/WebGL: subtle particle mesh or topological graph in Z depth connecting topics and Q&A nodes; multi-level parallax and highlighted active edges during camera moves |
| **Middle** | Floating cards and containers in 2.5D space: slides/content blocks on X/Y planes with slight Z depth and subtle tilt (CSS 3D perspective or R3F planes with `<Html>`), dynamic shadows and depth blur (`backdrop-blur`) on inactive nodes |
| **Front** | Small 3D accents inside key cards (light GLTF model, extruded bar chart, gently rotating icon) for dynamism without sacrificing 60 FPS or text legibility |

MVP ceiling: 2.5D cards with Z depth, parallax and SVG/Canvas edges; no complex GLTF models or heavy shaders (`R-UI-10`).

## Latency masking

The full `VAD → streaming ASR → semantic router` cycle takes **500–700 ms** (design target). The interface never freezes waiting; it converts compute time into organic visual feedback (`R-UI-02`):

| Window | Orchestrator state | Public screen | Speaker HUD |
| --- | --- | --- | --- |
| **0–150 ms** (phrase start) | `LISTENING` (VAD active) | Micro-pulse reactive to voice volume on active node border or background network; text unchanged | Same transcript begins |
| **150–500 ms** (partial transcript + embedding) | `ANTICIPATING` (pre-intent detected) | **Remains serene. Zero public flicker** | Highlighted edges + candidate node + private pre-visualization |
| **500–700 ms** (router confirmation + hysteresis) | `TRANSITIONING` (`GOTO_NODE` / `REVEAL_STEP` / `SHOW_QA_CARD`) | Spring camera flight (`stiffness 120`, `damping 20`) and progressive cascade reveal (stagger 60–90 ms) | Active node updated; pending steps refresh |

Fluidity rules: interruptible springs redirect mid-flight if the speaker changes course at ~400 ms; all manifest nodes pre-mount in a virtual pool or visibility LOD before the presentation (`R-UI-05`, `R-UI-06`).

## State bus and surfaces

- Backend orchestrator and visual client exchange lightweight JSON messages over WebSocket (`docs/03-data-contracts.md`), decoupling inference from the 60 FPS animation loop.
- **Remote proposal previews (`ADR-0008`, contract `0.3.0`):** `ANTICIPATING` carries private node-jump candidates (`candidate_node_id`) and optional zero-based step candidates (`candidate_step_index`) to the HUD; targets are whitelist-checked and never leave the HUD before confirmation. Remote `mic_qa` card proposals remain deferred to a separate proposal.
- **Public screen:** minimalist 2.5D canvas, live-build reveals, fluid camera, instant Q&A backup cards, zero technical controls or teleprompter traces.
- **Speaker HUD:** interactive node graph, bilingual streaming transcript with active phrases highlighted, private candidate preview, pending steps indicator, prominent `UNDO`, `PIN` and force buttons. Two same-origin windows on the main machine: `/hud` (speaker) and `/stage` (projector); a responsive smartphone HUD over LAN WebSocket is deferred to the next iteration.
- **Same-machine sync:** `BroadcastChannel` between the projector window and the HUD window/tab in under 5 ms, without a complex server (`R-UI-08`).
- **State authority (`D-01`):** Lane A (HUD) owns the active visual state and emits `ACTIVE_STATE_SYNC` (monotonic `state_version`, active node/step, `PIN`, `UNDO`) to Lane B's router; stale or out-of-order sync versions are rejected.
- **Graceful degradation:** manual HUD keys (`1..4`, `Q1..Q3`, `Z`/`Backspace`) stay active if network, ASR or router fails (`R-AU-07`, `R-UI-09`).

## Trace log and post-session reconstruction

The backend records the chronological sequence of executed `STATE_TRANSITION` events during the talk. A future post-session export consolidates only nodes, steps and Q&A cards actually shown into a clean linear PDF/deck (discarding unvisited graph branches). In the MVP the trace is saved as a JSON array of executed events in console/JSON; export is deferred (`R-SC-06`, §11.1).

## Provider and compute posture

`RouterProvider` isolates model/provider choice. The MVP may call a fast cloud API; local offline SLM inference (privacy/offline mode for NDAs or disconnected venues) is catalogued as a later optimization behind the same contract (`R-RT-10`).
