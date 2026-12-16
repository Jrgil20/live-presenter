# Examples

Valid reference payloads for the shared contract (`schemas/`). Checked by `python3 scripts/check_contracts.py`.

| File | What it demonstrates |
| --- | --- |
| [`manifest.example.json`](./manifest.example.json) | The one-afternoon MVP manifest: 4 topic nodes (`node_intro`, `node_problem`, `node_arch`, `node_metrics`), 3 Q&A cards, `domain_context`, bilingual `glossary_bias`, approval metadata (`approved`, `approved_by`, `approved_at`), and the three required voice triggers from proposal §11.3 |
| [`ws-events.example.json`](./ws-events.example.json) | Ordered state-bus excerpt: `LISTENING` → `TRANSCRIPT_UPDATE` (partial + final sharing `segment_id`) → `ANTICIPATING` → `GOTO_NODE` → `ACTIVE_STATE_SYNC` → `REVEAL_STEP` → `SHOW_QA_CARD` → `DISMISS_QA` → `PIN_NODE` → `UNDO_LAST_TRANSITION` → `FORCE_GOTO`, with monotonic `state_version` values |

## Notes

- Asset URLs (`assets/...`) are placeholders for pre-rendered whitelist assets; no binary assets are committed in the scaffold.
- Values like `transition_ms: 450`, latency budgets and coordinates are illustrative design targets from the proposal, not measured benchmarks.
- When using this manifest for the demo, replace the placeholder `embedding_model` and pre-render the referenced assets, then set `meta.approved` with `approved_by` and `approved_at` only after approving the full inventory (`R-CI-02`).
