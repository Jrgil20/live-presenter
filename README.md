# Live Presenter

Real-time AI presentation copilot that turns a speaker's voice into a non-linear, live-composed 2.5D visual narrative — from a pre-compiled graph of approved scenes and Q&A cards, never from content generated on stage.

> Working name. Proposal: *Presentaciones Dinámicas con IA en Tiempo Real* (Jesús Rodolfo Gil Farías & Jeaneth Hernández R., December 2026). Verbatim source: [`docs/00-proposal-original.md`](./docs/00-proposal-original.md).

## Status

**Contracts and initial Lane B implementation (2026-12-16).** The contract schemas are working version `0.2.0` and are frozen before implementation starts; Lane B has audio/ASR and router-stability slices in `apps/lane-b/`, while Lane A is not scaffolded yet. See [`STATUS.md`](./STATUS.md), [`docs/06-mvp-roadmap.md`](./docs/06-mvp-roadmap.md) and [`docs/11-audio-provider-evaluation.md`](./docs/11-audio-provider-evaluation.md).

## Authors & collaborators

| Name | GitHub |
| --- | --- |
| Jesús Rodolfo Gil Farías | [@Jrgil20](https://github.com/Jrgil20) |
| Jeaneth Hernández R. (Jean) | [@jeanethS](https://github.com/jeanethS) |

## Problem and value proposition

AI presentation tools automate the **prior creation** of static slides, but live execution stays rigid and linear. When a speaker jumps between topics, improvises, or takes Q&A, the static deck breaks the rhythm.

**Live Presenter** listens to the talk in real time, interprets intent and active topic, and orchestrates pre-compiled visual nodes, images and answer-backed Q&A cards non-linearly — so the presentation appears to be built live at the speaker's pace.

- **Pre-compute offline:** a scene manifest with topic nodes, revealable steps, a vectorized Q&A bank, `domain_context` and a bilingual `glossary_bias`.
- **Route live:** two-lane semantic router (fast lexical 400–800 ms + contextual semantic 1.2–2.5 s) with explicit `HOLD`/`UNKNOWN` abstention.
- **Orchestrate, never generate:** **Zero Unseen Flows** — the live engine only activates assets from an approved whitelist.
- **Protect the speaker:** Accept-to-Advance confirmation, private HUD anticipation, `PIN_NODE` / `FORCE_GOTO` / `DISMISS_QA` / `UNDO_LAST_TRANSITION`, keyboard fallback.

## Stack (proposed, not scaffolded yet)

| Layer | Responsibility | Suggested stack |
| --- | --- | --- |
| Streaming ASR | Dual-stream capture (`mic_presenter`, optional `mic_qa`), local VAD | Whisper streaming / Deepgram Nova + Silero VAD |
| Semantic router | Fast lexical lane + contextual semantic lane, `RouterProvider` port | Embeddings + fast SLM/LLM with structured output; cloud API in MVP, local offline later |
| State graph & knowledge | Nodes, visual assets, QA bank | In-memory state graph + vector search (pgvector / Qdrant local) |
| Dynamic renderer | 2D-first live build, adaptive layout, private HUD | React + Framer Motion (optional R3F/WebGL base), WebSockets, BroadcastChannel |
| Pre-generation | Pre-render images, charts and cards before the talk | Offline async pipeline + local asset cache |

## Architecture

Two times: **compile time (offline)** turns the talk material into a whitelist `manifest.json`; **run time (live)** captures isolated audio streams, transcribes with domain bias, routes intent in two lanes, validates every target against the whitelist, and emits JSON events over a state bus to a 2D-first 2.5D renderer plus a private speaker HUD. Public screen and HUD sync on the same machine via `BroadcastChannel`; a LAN WebSocket serves a phone HUD. Manual keyboard controls (`1..4`, `Q1..Q3`, `Z`/`Backspace`) always work as fallback. Full detail: [`docs/02-architecture.md`](./docs/02-architecture.md).

## Setup

Install workspace dependencies with `pnpm install`. Lane B code is currently the only implemented application package. Validate the documentation contracts with Python 3 (stdlib only):

```bash
python3 scripts/check_contracts.py
```

It validates every JSON Schema, cross-checks `examples/manifest.example.json` (unique ids, graph edges, whitelist references, MVP voice triggers), validates the event example sequence, checks local Markdown links and confirms the agent-guide symlinks.

## Commands

| Command | What it does |
| --- | --- |
| `pnpm --filter @live-presenter/lane-b typecheck` | Typecheck Lane B TypeScript (`tsc --noEmit`) |
| `pnpm --filter @live-presenter/lane-b test` | Run Lane B `node:test` suite |
| `python3 scripts/check_contracts.py` | Validate schemas, examples, internal links and symlinks (exit 0 = OK) |

## Structure

```text
live-presenter/
├── AGENTS.md              # Agent rules source of truth (CLAUDE.md, GEMINI.md, .cursorrules, ... are symlinks)
├── README.md              # This file
├── STATUS.md              # Current project status and next step
├── docs/                  # Structured specifications derived from the proposal
│   ├── 00-proposal-original.md
│   ├── 01-vision-and-scope.md ... 11-audio-provider-evaluation.md
│   └── adr/               # Architecture Decision Records (Proposed)
├── apps/lane-b/           # Lane B TypeScript package (audio/ASR/router/whitelist)
├── rules/                 # Hard invariants with stable R-* rule IDs
├── schemas/               # Normative JSON Schemas: manifest + WebSocket events
├── examples/              # Reference manifest (4 nodes + 3 QA cards) and event sequence
├── pnpm-workspace.yaml    # Workspace: packages/contracts, apps/lane-a, apps/lane-b
├── scripts/               # Zero-dependency contract checks
└── .agents/skills/        # Project skill runbook for agents
```

## MVP scope (one afternoon)

| In scope | Out of scope (deliberate debt) |
| --- | --- |
| 2D-first canvas: 4 topic nodes + 3 Q&A cards | Automatic compiler from Markdown/PDF |
| LISTENING / ANTICIPATING / TRANSITIONING latency masking | `.pptx` / PDF export (MVP saves event array only) |
| Dual-stream audio + two-lane router with `HOLD`/`UNKNOWN` | Heavy GLTF/shaders (2.5D cards + parallax suffice) |
| Accept-to-Advance in HUD; auto-advance only in guided lane (~400 ms countdown) | 100% local SLM inference (cloud API via `RouterProvider` in MVP) |

Lane split: **Lane A** frontend/HUD (Jean) and **Lane B** audio/router/whitelist (Jesús), meeting at the shared events in [`docs/03-data-contracts.md`](./docs/03-data-contracts.md). Details: [`docs/06-mvp-roadmap.md`](./docs/06-mvp-roadmap.md).

## Documentation index

| Doc | Content |
| --- | --- |
| [`docs/01-vision-and-scope.md`](./docs/01-vision-and-scope.md) | Problem, value proposition, users, MVP in/out scope, phases |
| [`docs/02-architecture.md`](./docs/02-architecture.md) | Precompute + live runtime, audio, router, renderer, state bus |
| [`docs/03-data-contracts.md`](./docs/03-data-contracts.md) | Manifest schema and WebSocket events, with assumptions flagged |
| [`docs/04-router-rules.md`](./docs/04-router-rules.md) | Two-lane router, hysteresis, polarity, cooldowns, `RouterProvider` |
| [`docs/05-ux-hud-and-choreography.md`](./docs/05-ux-hud-and-choreography.md) | Public screen vs HUD, operation modes, latency-masking timeline, controls |
| [`docs/06-mvp-roadmap.md`](./docs/06-mvp-roadmap.md) | MVP phases, one-afternoon plan, lane division, definition of done |
| [`docs/07-open-questions-and-risks.md`](./docs/07-open-questions-and-risks.md) | Nine risks with mitigations, technical gaps, contract inconsistencies |
| [`docs/08-glossary.md`](./docs/08-glossary.md) | Bilingual project glossary |
| [`docs/09-competitive-review.md`](./docs/09-competitive-review.md) | Competitor evidence, spec review and interruption rehearsal |
| [`docs/10-ai-usage.md`](./docs/10-ai-usage.md) | AI governance, audit findings and live Jesús + Jean decision ledger |
| [`docs/11-audio-provider-evaluation.md`](./docs/11-audio-provider-evaluation.md) | Audio/intelligence provider candidates, evaluation protocol and Lane B status |
| [`rules/`](./rules/README.md) | Normative rules (`R-CI`, `R-AU`, `R-RT`, `R-UI`, `R-SC`) |
| [`docs/adr/`](./docs/adr/README.md) | Decision records, currently Proposed |

## Contributing

Read [`AGENTS.md`](./AGENTS.md) and the rules under [`rules/`](./rules/README.md) before changing anything. Artifacts are written in English; verbatim Spanish trigger phrases stay in Spanish. Commits use Conventional Commits. Never commit secrets, API keys or personal paths.

Contributors using AI coding agents may optionally install companion skills from [Jrgil20/dev-ai-toolkit](https://github.com/Jrgil20/dev-ai-toolkit) (not required to clone, validate or contribute; see [`docs/10-ai-usage.md`](./docs/10-ai-usage.md)).
