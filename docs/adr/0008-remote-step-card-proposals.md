# ADR-0008: Additive remote step and card proposal events

- **Status**: Accepted
- **Date**: 2026-12-16

## Context

Contract `0.2.0` carried only `candidate_node_id` and `confidence` in `ANTICIPATING`. Lane B could preload node jumps in the HUD, but `"siguiente punto"` and `mic_qa` matches had no wire representation as private candidates. A step or card preview needs its full target (node + step index, or QA card id) without exposing private candidates to the public renderer. Changing the frozen contract required an additive, backward-compatible extension agreed by the owners (`R-SC-02`, `R-SC-03`, `D-08`).

## Decision

Bump the working contract to `0.3.0` and extend `ANTICIPATING` additively with `candidate_action` branches while preserving the legacy node-jump payload unchanged:

- Node jump (legacy): `{ "type": "ANTICIPATING", "candidate_node_id": "…", "confidence": 0..1 }`.
- Step proposal: `{ "type": "ANTICIPATING", "candidate_action": "REVEAL_STEP", "candidate_node_id": "…", "step_index": 0, "confidence": 0..1 }`.
- Card proposal: `{ "type": "ANTICIPATING", "candidate_action": "SHOW_QA_CARD", "candidate_qa_id": "…", "confidence": 0..1 }`.

Lane B emits step proposals for lexical/semantic `REVEAL_STEP` candidates (including `"siguiente punto"`) and card proposals for `mic_qa` question-pattern/semantic matches and manifest-approved fallback cards. Lane A validates frame shape, target/step whitelist membership, local `state_version` and confidence, keeps proposal identity local, never infers missing targets, and applies Accept-to-Advance: only the active node's next pending step in guided mode gets the visible ~400 ms countdown; jumps, skipped steps and cards always require confirmation.

## Alternatives considered

| Option | Pros | Cons | Why rejected |
| --- | --- | --- | --- |
| New event types (`STEP_CANDIDATE`, `QA_CANDIDATE`) | Explicit names | Larger event vocabulary; every consumer needs new type handling | Additive branches on the existing candidate family keep one private-preview contract and preserve legacy payloads |
| Keep step/card proposals local-only | No contract change | Voice `"siguiente punto"` and `mic_qa` cannot reach the HUD as preloaded candidates | Defeats the minimal-MVP live voice path |
| Server-assigned proposal id + `state_version` in the event | Centralized identity | Contradicts `D-01`/D3 (HUD owns confirmed view and local preview identity) | Keep identity and state version binding local to the HUD |
| Infer step/card target from a node-only preview | Smaller payload | Can show the wrong step or card on stage | Explicitly forbidden by D3; remote proposals must carry the full target |

## Consequences

- Positive: remote step/card proposals reach the HUD with the same private-preview and Accept-to-Advance guarantees as node jumps; existing `0.2.0` node-jump frames remain valid.
- Negative: schema and validators carry three `ANTICIPATING` shapes; Lane B and Lane A need coordinated tests for whitelist, step bounds, roles and countdown behavior.
- Validation: schema, event example, `docs/03-data-contracts.md`, ADR-0005 and this ADR updated; Lane A/B tests cover lexical `"siguiente punto"`, semantic step, `mic_qa` card proposals, approved fallback mapping and invalid/stale candidate rejection.
- Rules: `R-SC-02`, `R-SC-03`, `R-CI-03`, `R-RT-09`, `R-AU-02`, `R-UI-01`; decision `D-08` in [`docs/10-ai-usage.md`](../10-ai-usage.md).
