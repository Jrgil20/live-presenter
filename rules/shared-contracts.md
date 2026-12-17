# Shared Contracts

**Prefix:** `R-SC` · **Source:** proposal §8.1, §8.2, §11.2, §11.3

Both lanes build against one contract. The schemas are normative; prose explains them.

| ID | Rule | Source |
| --- | --- | --- |
| `R-SC-01` | **Single contract.** `schemas/manifest.schema.json` and `schemas/ws-events.schema.json` are the only shared interfaces between Lane A (frontend/HUD) and Lane B (audio/router/whitelist). `docs/03-data-contracts.md` explains them; `examples/` shows valid payloads. | §8.1, §8.2, §11.2 |
| `R-SC-02` | **Atomic contract change.** Any contract change updates schema, examples and `docs/03-data-contracts.md` in the same commit, and is agreed by both lanes before merge. Update the working version in the schema description. | §11.2 |
| `R-SC-03` | **Frozen before coding.** The MVP contract is frozen during the first 20 minutes of the implementation session; afterwards only additive, backward-compatible changes are allowed. | §11.2 |
| `R-SC-04` | **Lane surfaces.** Lane A owns frontend rendering, choreography and HUD. Lane B owns audio capture, ASR, semantic router and whitelist validation. Neither lane edits the other's surfaces without explicit agreement. | §11.2 |
| `R-SC-05` | **Event vocabulary.** Messages use the exact JSON shapes and `type` values defined in `schemas/ws-events.schema.json`. Do not rename fields or add envelope fields without an ADR and `R-SC-02`. | §8.2 |
| `R-SC-06` | **Trace log.** The backend appends every executed `STATE_TRANSITION` in chronological order. In the MVP the trace is saved as a JSON array of executed events (console/JSON); post-session linear rebuild/export (PDF/deck) is deferred. | §8.2, §11.1 |
| `R-SC-07` | **Deliberate debt stays out of MVP.** No automatic document compiler, no `.pptx`/PDF export, no heavy 3D, no local-only SLM requirement in the one-afternoon MVP unless scope is explicitly renegotiated and logged in `docs/`. | §11.1 |
| `R-SC-08` | **Traceability.** Docs and tests reference `R-*` rule IDs and proposal section numbers. Assumptions are labelled `Assumption:` and listed in `docs/07-open-questions-and-risks.md`. | — |

## Contract version

Working version: `0.3.0` (2026-12-16), adding optional `candidate_step_index` in `ANTICIPATING` over `0.2.0` (`ADR-0008`). Version changes are recorded in the schema `description` and in `docs/03-data-contracts.md`.
