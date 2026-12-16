---
name: live-presenter
description: >-
  Repository runbook and invariants for Live Presenter, a real-time AI presentation copilot
  that routes a speaker's voice over a pre-compiled scene manifest and composes 2.5D visuals
  live. Use when editing this repo, designing the MVP lanes, changing manifest or WebSocket
  contracts, writing router or HUD behavior, or checking compliance with Zero Unseen Flows,
  Accept-to-Advance and latency-masking rules.
---

# Live Presenter — Agent Runbook

Read [`AGENTS.md`](../../../AGENTS.md) and the matching file in [`rules/`](../../../rules/README.md) before editing. The original proposal is preserved verbatim at [`docs/00-proposal-original.md`](../../../docs/00-proposal-original.md); structured specs are in `docs/`.

## Project in one paragraph

Offline: compile a whitelisted scene manifest (`meta`, `nodes[]` with revealable `steps[]`, `qa_bank[]`, embeddings, pre-rendered assets). Live: isolated audio (`mic_presenter` for nodes/steps, optional `mic_qa` for Q&A) → streaming ASR with domain bias → two-lane router (lexical 400–800 ms + semantic 1.2–2.5 s with `HOLD`/`UNKNOWN`) → whitelist gate → JSON events over WebSocket/BroadcastChannel → 2D-first React + Framer Motion renderer plus private speaker HUD. Zero live generation (`R-CI-01`).

## Non-negotiables (short list)

- **Zero Unseen Flows** (`R-CI-01`…`R-CI-06`): only manifest targets; unknown target = reject, no visual change; off-inventory question = HUD suggestion or pre-approved fallback.
- **Audio isolation** (`R-AU-01`…`R-AU-07`): no diarization; manual HUD Q&A trigger if no `mic_qa`; `echoCancellation` + `noiseSuppression`; bilingual ASR with `glossary_bias`.
- **Router stability** (`R-RT-01`…`R-RT-11`): abstain on doubt; weights `[0.2, 0.3, 0.5]`; polarity filter before node jump; 1,200 ms cooldown; UNDO blacklists reverted node 8–10 s; favor pending `REVEAL_STEP`; Accept-to-Advance unless guided lane with visible ~400 ms countdown.
- **Visual contract** (`R-UI-01`…`R-UI-10`): `ANTICIPATING` only in HUD; public screen serene; spring `stiffness 120`, `damping 20`; stagger 60–90 ms; 150–250 ms transitions; `prefers-reduced-motion`; keyboard `1..4`, `Q1..Q3`, `Z`/`Backspace` always active.
- **Contract discipline** (`R-SC-01`…`R-SC-08`): schemas in `schemas/` are normative; update schema + example + `docs/03-data-contracts.md` in one commit; lane A = frontend/HUD (Jean), lane B = audio/router/whitelist (Jesús).

## Repo commands

```bash
pnpm --filter @live-presenter/lane-b typecheck   # Lane B TypeScript strict check
pnpm --filter @live-presenter/lane-b test        # Lane B node:test suite
python3 scripts/check_contracts.py               # validate schemas, examples, links, symlinks
```

Lane B code lives in `apps/lane-b/`; Lane A is not scaffolded yet. Keep these commands and `AGENTS.md` in sync.

## Working agreements

- Repo artifacts in English; keep Spanish trigger phrases verbatim: `"veamos los números"` → `node_metrics`, `"siguiente punto"` → `REVEAL_STEP`, `"volver atrás"` → `UNDO_LAST_TRANSITION`.
- Package manager: `pnpm` only once code starts; TypeScript strict; no `any`.
- One-afternoon MVP scope is fixed in `docs/06-mvp-roadmap.md`: 4 nodes + 3 Q&A cards; no document compiler, no `.pptx`/PDF export, no heavy 3D, no local-only SLM requirement.
- Unresolved contract questions (e.g. trigger phrase vs Accept-to-Advance precedence) are in `docs/07-open-questions-and-risks.md` §3 — do not silently invent a decision; record it in an ADR and update the contract.
- Never state unmeasured latency/FPS/accuracy as results. Proposal numbers are design targets.
