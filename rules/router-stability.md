# Router Stability

**Prefix:** `R-RT` · **Source:** proposal §6, §8.2, §8.3, §10.3, §11.1, §11.2

The router is a stability system first and a classifier second. When unsure, it abstains and leaves the screen untouched.

| ID | Rule | Source |
| --- | --- | --- |
| `R-RT-01` | **Two lanes.** *Lexical lane* (fast, ~400–800 ms) runs over partial transcripts and matches explicit `voice_triggers`, node `trigger_phrases` and step `trigger_phrases`. *Semantic lane* (~1.2–2.5 s) classifies the last complete thought unit through `RouterProvider` (cross-encoder / SLM re-ranking). | §6, §8.1, §8.2 |
| `R-RT-02` | **Explicit abstention.** The semantic lane returns a ternary decision: advance to node, reveal step, or `HOLD`/`UNKNOWN`. `HOLD` and `UNKNOWN` must produce zero visual state change on the public screen. | §6, §8.3 |
| `R-RT-03` | **No pure-cosine threshold decisions.** Raw embedding cosine similarity with fixed cutoffs is not a valid decision rule. Decisions come from the contextual classifier with abstention; any numeric calibration from §8.3 is a tunable default, not the decision architecture. | §6, §8.3 |
| `R-RT-04` | **Sliding context window.** Evaluate the last 2–3 transcribed sentences, weighting the most recent most heavily: `w = [0.2, 0.3, 0.5]`. | §8.3 |
| `R-RT-05` | **Cooldown after transition.** After a standard transition completes, ignore new transition decisions for 1,200 ms. | §8.3 |
| `R-RT-06` | **Polarity and negation filter.** Before emitting a node change, a lightweight polarity/SLM check rejects negated, ironic or counterfactual mentions (for example "no vamos a ver...", "lejos de...", "a diferencia de...") even when embedding similarity is high. | §5.8, §8.3 |
| `R-RT-07` | **UNDO and temporary blacklist.** `UNDO_LAST_TRANSITION` (key `Z`/`Backspace`, HUD button or voice "volver atrás") returns the camera immediately to the previous node and blacklists the reverted node for 8–10 s: incoming candidates toward it are ignored while the speaker clarifies. | §8.2, §8.3, §11.3 |
| `R-RT-08` | **Local step priority.** If the active node still has pending `steps[]`, favor `REVEAL_STEP` over a global node jump. Working defaults from §8.3: lower bar for revealing a step (~0.62) and a higher bar for jumping to another node (>0.78). | §8.3 |
| `R-RT-09` | **Accept-to-Advance default.** The router preloads the candidate privately in the HUD. Effective advance is validated with explicit confirmation (click, tap or clicker key). Automatic advance is permitted only in guided-lane mode with a visible ~400 ms countdown. `UNDO_LAST_TRANSITION` and manual overrides execute immediately. | §6, §10.3, §11.1 |
| `R-RT-10` | **Provider-agnostic port.** Routing goes through `RouterProvider`. A fast cloud API is acceptable for the MVP; local offline SLM inference is a later optimization behind the same port. Provider errors or timeouts fail safe to `HOLD`. | §3, §6, §11.1 |
| `R-RT-11` | **Whitelist gate after routing.** Any router output is validated against the manifest (`R-CI-03`) before it becomes a visual event. Invalid output is dropped as `HOLD`. | §6, §11.2 |

## Open calibration points

- Precedence between `trigger_phrases` ("force an immediate jump", §8.1) and Accept-to-Advance (§6) is resolved by `D-03` (`docs/10-ai-usage.md`): verbal triggers preload a candidate in the HUD and every visual advance follows `R-RT-09`; explicit `UNDO_LAST_TRANSITION` and manual overrides always execute.
- Internal router label `ADVANCE_NODE` (§8.3) maps to the visual event `GOTO_NODE` (§8.2).
