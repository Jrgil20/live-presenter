# ADR-0003: Two-lane semantic router with abstention

- **Status**: Proposed
- **Date**: 2026-12-16

## Context

Real speech is messy: 2–3 sentences take 8–14 s, speakers digress and mention future topics in passing. Pure embedding cosine similarity with fixed thresholds fires on negations ("hoy no vamos a entrar en métricas"), counterfactuals and passing mentions, causing visual jitter.

## Decision

Split routing into a fast lexical lane (~400–800 ms) for explicit triggers and a contextual semantic lane (~1.2–2.5 s) that classifies the last complete thought unit with ternary output (`ADVANCE_NODE` / `REVEAL_STEP` / `HOLD`-`UNKNOWN`). Abstain on doubt; add sliding window weights `[0.2, 0.3, 0.5]`, polarity/negation filter, 1,200 ms cooldown, 8–10 s UNDO blacklist and local-step priority.

## Alternatives considered

| Option | Pros | Cons | Why rejected |
| --- | --- | --- | --- |
| Pure cosine similarity with fixed thresholds | Cheap, fast | High false positives on negations and passing mentions | Explicitly rejected in proposal §6, §8.3 |
| LLM call on every partial transcript | Simple architecture | Too slow and costly for fast triggers | Fails latency budget |
| Always ask the speaker to confirm anything | Full control | Too slow for natural flow; no fast path | Poor stage experience |

## Consequences

- Positive: stable screen, fast path for explicit commands, graceful uncertainty.
- Negative: more state and tests (cooldown, blacklist, polarity fixtures); semantic lane needs provider latency below ~2.5 s.
- Rules: `R-RT-01`…`R-RT-11`.
