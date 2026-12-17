# ADR-0008: Step candidates in `ANTICIPATING`

- **Status**: Proposed, needs agreement from both lanes (`R-SC-02`)
- **Date**: 2026-12-16

## Context

When the speaker says "siguiente punto", the router finds the next step, but the suggestion never reaches the HUD. `ANTICIPATING` carries only a node, so the Lane B server sends it for `GOTO_NODE` candidates and drops `REVEAL_STEP` ones. The HUD cannot guess the step from a node (D3 in the [roadmap](../06-mvp-roadmap.md)).

Both ends are otherwise ready. The router produces `target_id` and `step_index`, and the HUD can show, confirm and count down a step suggestion.

## Decision

Add one optional field to `ANTICIPATING` and move the contract to `0.3.0`:

```json
{ "type": "ANTICIPATING", "candidate_node_id": "node_arch", "candidate_step_index": 1, "confidence": 0.9 }
```

| Frame | Meaning |
| --- | --- |
| Without `candidate_step_index` | Jump to `candidate_node_id`, as today |
| With `candidate_step_index` | Reveal that step of `candidate_node_id` |

- `candidate_step_index` is an integer, zero-based, with the same meaning as `step_index` in `REVEAL_STEP`. The next step has the index given by `active_step_index`.
- Lane B sends it only for the active node and a step in the manifest.
- The HUD checks again. It drops the suggestion if the node is not active, the step is already visible or not in the manifest, or a card is open.
- It is still a private suggestion. In Copilot the speaker confirms it. In guided mode only the next step gets the cancelable 400 ms countdown (`R-RT-09`). The stage never receives it (`R-UI-01`).

## Alternatives considered

| Option | Why rejected |
| --- | --- |
| New event `ANTICIPATING_STEP` | A second type for the same idea, with its own handling in both lanes |
| Lane B sends `REVEAL_STEP` as a suggestion | That event means an executed change and goes into the trace |
| The HUD matches the phrase in the transcript | Duplicates the router and misses paraphrases found by the semantic lane |

## Consequences

- Semantic step suggestions arrive the same way, not only the literal phrase.
- The HUD must be updated first. Its current parser rejects frames with unknown fields, so with an older HUD the suggestion is lost but nothing wrong is shown.
- Q&A suggestions from `mic_qa` stay out. They have no node, and `candidate_node_id` is required, so they need their own decision.

## Changes if accepted

All in one commit, as `R-SC-02` requires.

| Owner | File | Change |
| --- | --- | --- |
| Both | `schemas/ws-events.schema.json`, `examples/ws-events.example.json`, `docs/03-data-contracts.md` | Optional field, example and version |
| Jesús | `packages/contracts/src/events.ts`, `apps/lane-b/src/server/lane-b-ws-server.ts` | Shared event type (`D-04`), and send step candidates from the lexical and semantic lanes |
| Jean | `apps/lane-a/src/live/inbound.ts`, `apps/lane-a/src/app/hud-controller.ts` | Accept the field and turn it into a step suggestion |

## Evidence

Tried on 2026-12-16 in a temporary copy that was not merged, with simulated transcripts, the real Lane B server and the HUD parser and suggestion rules:

- "Siguiente punto" with one of three steps visible gave a suggestion for step `1`. In guided mode it had the countdown.
- The router alone, outside the cooldown, holds on "todavía no, siguiente punto" and when all steps are visible.
- A second "siguiente punto" within 1,200 ms of a change is held by the existing cooldown. After 1,300 ms it gave the next step.
- The current HUD parser rejected the new frame.
- The contract check and the existing tests of both lanes passed.

Not tried: the semantic lane, the full HUD window and a live microphone.
