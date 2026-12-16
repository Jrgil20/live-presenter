# Competitive review and rehearsal plan

16 December 2026. This review compares vendor documentation with the [original proposal](./00-proposal-original.md) and the current specification. No product was benchmarked. Live Presenter has no working application yet. These recommendations leave the [shared contract](./03-data-contracts.md) unchanged.

## What to test against competitors

| Product | Documented overlap | Comparison to run |
| --- | --- | --- |
| [Aitho](https://aitho.app/) | Voice-following slides, private notes and Spanish support. Its [FAQ](https://aitho.app/faq.html) describes repeating or typing a question to get a private draft based on slides and attached documents, with optional web lookup. | Measure how long it takes to put the correct, approved chart and source in front of the audience after an interruption. A private answer alone does not complete this task. |
| [SAYA Teleprompter](https://www.sayagain.app/teleprompter) | English speech tracking, automatic slide advance, keeping position through a digression and resuming. Its separate [Stage Sync API](https://www.sayagain.app/stage-sync) supplies slide cues to other players and handles skips and questions. | Compare a pause and resume with an interruption that needs a different visual, followed by a return to the exact reveal step. Use English for a common baseline. |

The proposed advantage is the combination of a public evidence card, speaker approval and precise recovery during an unscripted exchange. The sources above do not establish whether competitors support that whole sequence. Voice navigation, private Q&A and resuming after a question already have precedents. Test Spanish with English technical terms separately from single-language support.

## Rehearsal scenario

Stop on the second reveal in architecture. An audience member asks about cost per hour of audio. With a dedicated Q&A microphone, match the question against the three approved cards. Without it, the speaker selects a card manually in the HUD. Keep the presenter microphone isolated under R-AU-01 through R-AU-03.

The speaker checks the proposed cost chart and its source, then displays it. Dismiss the card and check that the audience sees architecture at the same reveal, with no extra advance. Repeat with an unsupported question. No unapproved figure should reach the screen.

## Findings before the contract freeze

| Original proposal | Current position | Remaining test or decision |
| --- | --- | --- |
| §§6–8.2, public zoom during anticipation | The [HUD specification](./05-ux-hud-and-choreography.md) already keeps candidates private. | Replace a candidate while the speaker confirms it. Only the reviewed target may appear. Decide how to reject stale confirmations and duplicate actions before adding any wire fields. |
| §§6–8.3, partial speech and instant commands | R-RT-09 defaults to explicit acceptance. [C4 and C5](./07-open-questions-and-risks.md) remain open. | Try “veamos los números… más adelante” and “para volver atrás en la historia”. Check that a revised transcript cannot advance twice or undo a valid step. |
| §§5.7 and 8.1, approved inventory | R-CI-01 excludes live generation. C6 leaves card details open. | Review value, unit, reporting period and source together. An approved number under the wrong period is still misleading. |
| §§3, 7 and 8.2, timing | The 500–700 ms transition example cannot describe every 1.2–2.5 s semantic decision. | Measure speech cue to private suggestion separately from confirmation to public display. Report lexical and semantic results separately. |
| §§10–11, screen setup | R-UI-08 uses [BroadcastChannel](https://developer.mozilla.org/en-US/docs/Web/API/Broadcast_Channel_API) on one computer. | Use extended displays and two same-origin windows in the same browser partition. Verify the projector after reload. A phone needs a separate network path. |

## One-afternoon evaluation

1. Use the [four-node, three-card scope](./06-mvp-roadmap.md). Compare a clicker with a person operating the HUD manually. Alternate the order. Record time to correct public evidence, errors on return and times the presenter loses their train of thought.
2. Record three five-minute takes. Mark ten intended transitions and ten mentions that should leave the screen unchanged per take. Include a 1 → 4 → 2 detour, a paraphrase, negation and code-switching. Tune on the first take only.
3. On the two held-out takes, score suggestions before human intervention, accepted suggestions and actual public changes separately. Disconnect speech recognition, undo during a pending suggestion and reload the projector with a card visible. Verify keyboard fallback, the 8–10 s suppression window and recovery of the last confirmed view.

**Proposed pilot targets, not measured results.** At least 18 of 20 intended suggestions correct within 2.5 seconds, at most one false suggestion across 20 negative cases, zero unconfirmed public changes in default mode and exact recovery after every interruption. Record missed suggestions separately. If the speaker cannot show evidence faster than with a clicker, revisit the interaction before adding visual complexity. This small sample cannot establish production reliability.
