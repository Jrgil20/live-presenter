# Closed Inventory — Zero Unseen Flows

**Prefix:** `R-CI` · **Source:** proposal §5.7, §6, §8.1, §10.1, §10.5, §11.2

The speaker must never be surprised by anything projected behind them. Live AI orchestrates a closed, pre-approved inventory; it does not create.

| ID | Rule | Source |
| --- | --- | --- |
| `R-CI-01` | **Zero Unseen Flows.** Live execution may only transition to, reveal or recompose assets present in the approved `manifest.json`: topic nodes, revealable steps and Q&A cards. Generating unseen screens, flows, diagrams, text or cards on stage is forbidden. | §5.7, §6 |
| `R-CI-02` | **100% inventory approval.** Before a session starts, the speaker reviews and approves the full visual inventory (every node, step payload and Q&A card). Only approved manifests are loadable in a live session. | §10.1 |
| `R-CI-03` | **Whitelist validation on every transition.** Before dispatching `GOTO_NODE`, `REVEAL_STEP`, `SHOW_QA_CARD`, `PIN_NODE` or `FORCE_GOTO`, validate the target id (and `step_index` for steps) against the loaded manifest. Reject unknown targets with no visual change. | §6, §11.2 |
| `R-CI-04` | **Off-inventory questions stay off the public screen.** When a question is outside the Q&A bank, the system either suggests an answer in the private HUD or shows a pre-approved generic fallback card. Never invent a new visual answer live. | §6 |
| `R-CI-05` | **Domain anchoring.** ASR, vector search and router are conditioned on `meta.domain_context` and `meta.glossary_bias` so polysemous terms resolve inside the talk's domain (for example "Chad" as República del Chad, not the internet meme). Out-of-domain associations are discarded. | §5.6, §8.1, §10.5 |
| `R-CI-06` | **Pre-rendered assets only in the MVP.** All images, charts, diagrams and cards are pre-generated or hand-authored before the session. No live image or slide generation in the MVP. | §3, §11.1 |

## Boundaries

- The whitelist is the manifest itself. There is no second hidden asset list.
- A manifest with an unapproved asset is invalid for a live session, even if it validates against the JSON Schema (`R-CI-02`).
- The fallback card must be declared in the manifest (for example as a `qa_bank` entry) so it is part of the reviewed inventory.
