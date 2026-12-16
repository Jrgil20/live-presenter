# Vision and Scope

Source: proposal §1, §2, §4, §5.4, §8.4, §9, §10, §11.1.

## Problem

AI presentation tools (Gamma, Tome, Copilot, Beautiful.ai, Manus Slides) automate **prior creation** of static slides. Live execution remains rigid and linear: advancing/going back one slide at a time. When a speaker jumps between points, improvises, or enters Q&A, static slides break the rhythm or force manual searching.

## Value proposition

Shift from *generating presentations with AI* to **presenting dynamically with AI**:

- The system listens to the talk in real time, interprets intent and active topic.
- It orchestrates and visually assembles pre-compiled slides, images and knowledge-backed answers non-linearly.
- The audience perceives a presentation built live at the speaker's pace, without live generative risk.

## Who it is for

| Segment | Why it fits |
| --- | --- |
| Iterative power presenters | Speakers who polish narrative, timing, visual hierarchy and objection answers; they want an expressive non-linear environment, not a disposable one-click deck |
| Startup pitches and demo days (VCs) | 3–5 minute talk where Q&A drives the investment decision |
| Sales engineers / complex B2B presales | Live technical demos that adapt to client objections |
| Academic defenses, technical talks, education | Questions require navigating documentary evidence instantly |
| Advanced Gamma/Canva subscribers | Users past the static-generation novelty who demand live control and sophistication |

**Success criterion (avoid shelfware):** the authors and nearby presenters adopt it enthusiastically in real talks, hackathons, defenses or technical demos because it gives a palpable advantage no other tool offers. Mass startup metrics are explicitly not the primary success measure.

## Differentiation

| Alternative | Limitation |
| --- | --- |
| Static deck generators (Gamma, Tome, Beautiful.ai, Manus Slides) | Authoring before the talk; output is static/linear |
| Audience interaction tools (Mentimeter, Slido) | Aggregate poll/Q&A responses; do not orchestrate the speaker's visual narrative by voice |
| Voice-to-slide prototypes (PrezPal, Generative UI demos) | Generate whole slides on the fly from explicit commands: high latency, unpredictable, weak aesthetic control |
| **Live Presenter** | Pre-compiles a graph of scene nodes and Q&A cards, then runs a real-time semantic orchestrator that navigates, reveals and composes approved assets by voice |

## Two operation modes

| Mode | Behaviour | For whom |
| --- | --- | --- |
| **Modo Co-Piloto Libre (non-linear)** | AI tracks the speaker's voice and composes the stage live, jumping freely between concepts | Experienced presenters, founders, technical presales who improvise |
| **Modo Carril Guiado / Ancla Estructural (semi-linear)** | HUD shows the topic tree, suggested next node and speaker notes; voice-driven Q&A cards react without breaking the base sequence; allows auto-advance with visible countdown | Speakers who use slides as teleprompter or route map |

Details: [`05-ux-hud-and-choreography.md`](./05-ux-hud-and-choreography.md).

## MVP scope (one afternoon, ~4–5 hours)

From proposal §11.1.

### In scope — the 2D-first magic core

1. **2D-first canvas with 4 topic nodes + 3 Q&A cards** in React with ultra-light layout animations (150–250 ms), `prefers-reduced-motion` support and no GPU/CPU overload on ordinary laptops.
2. **Transitions with latency masking:** explicit `LISTENING`, `ANTICIPATING`, `TRANSITIONING` states, interruptible spring animations and progressive step reveal (`steps[]`).
3. **Dual-stream audio + two-lane inference:** `mic_presenter` capture with manual HUD fallback for Q&A when no `mic_qa`; fast lexical lane (~400–800 ms) for key commands and semantic lane (~1.2–2.5 s) with `HOLD`/`UNKNOWN` state.
4. **Accept-to-Advance policy in the HUD:** private candidate pre-load confirmed with a quick click/key; continuous auto-advance reserved for guided-lane mode with a ~400 ms visible countdown.

### Out of scope — deliberate debt

| Deferred item | MVP substitute |
| --- | --- |
| Automatic compiler from PDF/Markdown | One `manifest.json` authored by hand or LLM-assisted in ~10 minutes |
| `.pptx` / PDF post-session export | Event array saved to console/JSON |
| Complex GLTF 3D models or heavy shaders | 2.5D cards with Z depth, parallax, SVG/Canvas edges |
| 100% local SLM inference | Provider-agnostic `RouterProvider`; fast cloud API acceptable in the MVP, local offline SLM is a later optimization (offline/NDA/private mode) |

## Implementation phases (full roadmap)

From proposal §8.4.

| Phase | Focus | Key output |
| --- | --- | --- |
| 1 — Automatic context transition core (priority MVP) | Autonomous advance/navigation of pre-compiled nodes driven by the speaker's discourse | Validated semantic synchrony before complex animation layers |
| 2 — Audio pipeline + router with hysteresis | Silero VAD, incremental ASR (Deepgram Nova or local Whisper streaming), in-memory cosine over precomputed embeddings, events wired to frontend | `LISTENING`, `ANTICIPATING`, `TRANSITIONING` live |
| 3 — Automatic compiler from documents | Offline script ingesting Markdown/PDF, extracting nodes, generating `manifest.json`, pre-rendering visuals, computing vectors | One-command manifest generation |

The one-afternoon MVP is a vertical slice across phases 1–2 with a hand-authored manifest (phase 3 deferred). Plan: [`06-mvp-roadmap.md`](./06-mvp-roadmap.md).
