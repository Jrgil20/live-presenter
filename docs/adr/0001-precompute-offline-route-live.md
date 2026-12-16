# ADR-0001: Pre-compute assets offline and route live

- **Status**: Proposed
- **Date**: 2026-12-16

## Context

Generating slides, images or diagrams on the fly during a talk takes seconds per slide, hallucinate visuals and makes control impossible for a speaker in front of an audience. Static deck generators solve authoring, not live execution. The speaker needs an expressive non-linear environment with zero risk of unseen content appearing on the projector.

## Decision

Pre-compute visuals offline into a whitelisted scene manifest (nodes, revealable steps, Q&A cards, embeddings) and use the live AI only as a router and compositor of approved assets (**Zero Unseen Flows**).

## Alternatives considered

| Option | Pros | Cons | Why rejected |
| --- | --- | --- | --- |
| Generate slides on the fly from voice | No preparation; unlimited content | 3–10 s per slide, visual hallucinations, speaker loses control | Unacceptable stage latency and risk |
| Static deck with manual navigation | Simple, familiar | Breaks rhythm on jumps and Q&A; speaker hunts for slides | Does not solve the core problem |
| Full live RAG answer generation on public screen | Fresh answers | Unpredictable content behind the speaker | Violates closed inventory |

## Consequences

- Positive: predictable sub-second routing, safe visuals, high visual polish possible before the talk.
- Negative: preparation is required (manifest authoring/review); MVP needs a hand-authored manifest until the phase-3 compiler exists.
- Rules: `R-CI-01`…`R-CI-06`; risks §5.7.
