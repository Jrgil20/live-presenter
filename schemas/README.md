# Schemas

Normative shared contract between Lane A (frontend/HUD) and Lane B (audio/router/whitelist). Working version `0.3.0` (2026-12-16); adds optional `candidate_step_index` in `ANTICIPATING` over `0.2.0` (`ADR-0008`).

| File | Validates | Doc |
| --- | --- | --- |
| [`manifest.schema.json`](./manifest.schema.json) | Offline scene manifest: `meta`, `nodes[]`, `qa_bank[]` | [`docs/03-data-contracts.md`](../docs/03-data-contracts.md) |
| [`ws-events.schema.json`](./ws-events.schema.json) | Single state-bus message: `LISTENING`, `TRANSCRIPT_UPDATE`, `ANTICIPATING`, `GOTO_NODE`, `REVEAL_STEP`, `SHOW_QA_CARD`, `PIN_NODE`, `FORCE_GOTO`, `DISMISS_QA`, `UNDO_LAST_TRANSITION`, `ACTIVE_STATE_SYNC` | [`docs/03-data-contracts.md`](../docs/03-data-contracts.md) |

## Rules

- Schemas follow JSON Schema draft 2020-12 and reject unknown properties (`additionalProperties: false`) so drift is caught early.
- Fields marked `[assumption]` in descriptions are working names for prose-only proposal concepts; confirm them before building corresponding UI (`docs/07-open-questions-and-risks.md` §3).
- Any change updates schema + examples + `docs/03-data-contracts.md` in one commit (`R-SC-02`) and bumps the working version in the `description` fields.

## Validate

```bash
python3 scripts/check_contracts.py
```
