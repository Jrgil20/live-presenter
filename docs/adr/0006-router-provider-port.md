# ADR-0006: Provider-agnostic RouterProvider

- **Status**: Proposed
- **Date**: 2026-12-16

## Context

The authors have experience running local SLMs/embeddings, and offline operation is valuable for NDAs and disconnected venues. However, local inference deployment friction would slow down the one-afternoon MVP, and model choice will change.

## Decision

Define routing behind a `RouterProvider` port. The MVP may use a fast cloud API. Local offline SLM inference is implemented later behind the same interface without changing the contract or frontend. Provider failures fail safe to `HOLD` while manual controls keep working.

## Alternatives considered

| Option | Pros | Cons | Why rejected |
| --- | --- | --- | --- |
| Local SLMs required from day one | Privacy, offline, no API cost | Setup/deploy friction; slower demo iteration | Too much for the afternoon MVP |
| Cloud-only hardcoded calls | Simplest code | Lock-in; no offline path | Violates stated offline/privacy goal |
| No abstraction, provider per feature | Flexible | Contract drift, untestable router | Bad boundaries |

## Consequences

- Positive: swap providers, test router with fakes, later offline/NDA mode without UI changes.
- Negative: port abstraction and structured output contract to maintain; cloud latency/API key handling in MVP.
- Rules: `R-RT-10`.
