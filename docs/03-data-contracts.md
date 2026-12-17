# Data Contracts

Source: proposal §8.1, §8.2, §11.3. Normative schemas: [`schemas/manifest.schema.json`](../schemas/manifest.schema.json) and [`schemas/ws-events.schema.json`](../schemas/ws-events.schema.json). Rule prefix: `R-SC`, `R-CI`.

Working contract version: **`0.3.0`** (2026-12-16). Version `0.3.0` is an additive extension over `0.2.0`: the legacy node-jump `ANTICIPATING` shape is unchanged, and `candidate_action` branches add remote `REVEAL_STEP` and `SHOW_QA_CARD` proposals (`D-08`). Fields described in prose by the proposal but without an explicit key are marked **Assumption** here and in the schema description. Decisions `D-01`–`D-04` and `D-08` in [`10-ai-usage.md`](./10-ai-usage.md) are applied below.

## 1. Scene manifest (`manifest.json`)

Generated offline before the talk. Defines the spatial 2.5D topology, per-node revealable blocks and the indexed Q&A bank. Reference: [`examples/manifest.example.json`](../examples/manifest.example.json).

### `meta`

| Field | Type | Notes |
| --- | --- | --- |
| `presentation_id` | string | Unique presentation identifier |
| `title` | string | Presentation title |
| `speaker` | string | Speaker name |
| `created_at` | string (date-time) | ISO-8601 timestamp |
| `embedding_model` | string | Model used to embed nodes and Q&A patterns |
| `approved` | boolean | **Required**; `true` only after the speaker approved 100% of the visual inventory (`R-CI-02`). Live sessions reject manifests where this is not `true` |
| `approved_by` | string | **Required**; person(s) who approved the inventory |
| `approved_at` | string (date-time) | **Required**; ISO-8601 timestamp of inventory approval |
| `domain_context` | string | High-level semantic description of the whole talk for contextual anchoring and anti-polysemy |
| `glossary_bias` | string[] | Bilingual key terms, acronyms and protected entities for ASR/Router disambiguation, e.g. `"Chad: República del Chad"`, `"cold-start"`, `"embedding"` |
| `voice_triggers` | object[] | Deterministic global verbal triggers: `{ phrase, action, target_id? }`, e.g. `"volver atrás"` → `UNDO_LAST_TRANSITION`, `"siguiente punto"` → `REVEAL_STEP`. `GOTO_NODE` and `REVEAL_STEP` preload a candidate in the HUD and require confirmation (`R-RT-09`); `UNDO_LAST_TRANSITION` executes immediately |

### `nodes[]` (topic nodes)

| Field | Type | Notes |
| --- | --- | --- |
| `topic_id` | string | Unique id, pattern `^[a-z][a-z0-9_]*$` (e.g. `node_intro`, `node_arch`, `node_metrics`) |
| `title` | string | Visible title in graph and card header |
| `semantic_anchors` | string[] | Key phrases and conceptual summary used for live semantic similarity |
| `spatial` | object | `{ x, y, z, tilt_deg }` coordinates in 2.5D space |
| `connected_to` | string[] | Node ids connected by graph edges (listed beside spatial coordinates in §8.1; modeled as a node-level field) |
| `steps[]` | object[] | Revealable sub-elements (see below) |
| `trigger_phrases` | string[] | Local verbal triggers (e.g. "veamos los números", "pasemos a la arquitectura"); they preload the candidate in the HUD and do not bypass `R-RT-09` confirmation |

### `nodes[].steps[]`

| Field | Type | Notes |
| --- | --- | --- |
| `step_id` | string | Unique within the node |
| `trigger_keywords` | string[] | Keywords for lexical/step detection |
| `trigger_phrases` | string[] | Exact phrases that reveal this step |
| `component_type` | enum | `heading`, `metric_card`, `code_block`, `micro_3d_chart`, `image` |
| `payload` | object | Component-specific pre-approved content, rendered as-is; never generated live |

### `qa_bank[]` (reactive Q&A cards)

| Field | Type | Notes |
| --- | --- | --- |
| `qa_id` | string | Unique question id |
| `question_patterns` | string[] | Semantic variants of the expected question |
| `card_payload` | object | Short card title, key data point, pre-rendered chart/diagram and source |
| `card_payload.title` | string | **Required**; short card title |
| `card_payload.key_fact` | string | **Assumption** for "dato clave" |
| `card_payload.visual_asset_url` | string | **Assumption** for "gráfico o diagrama pre-renderizado" |
| `card_payload.source` | string | **Assumption** for "fuente de respaldo" |

## 2. WebSocket events (state bus)

One JSON message per WebSocket frame, discriminated by `type`. Schema: [`schemas/ws-events.schema.json`](../schemas/ws-events.schema.json). Valid sequence example: [`examples/ws-events.example.json`](../examples/ws-events.example.json).

| Event family (§8.2) | `type` values | Shape | Window |
| --- | --- | --- | --- |
| `AUDIO_VAD_STATE` | `LISTENING` | `{ "type": "LISTENING", "rms_level": 0.42 }` | 0–150 ms |
| `TRANSCRIPT_UPDATE` (HUD sync, `D-02`) | `TRANSCRIPT_UPDATE` | `{ "type": "TRANSCRIPT_UPDATE", "segment_id": "seg_001", "text": "veamos los números", "is_final": true, "language": "es", "active_phrases": ["veamos los números"] }` — `active_phrases` optional | Streaming |
| `INTENT_CANDIDATE` | `ANTICIPATING` | Node jump: `{ "type": "ANTICIPATING", "candidate_node_id": "node_metrics", "confidence": 0.78 }`. Step proposal (0.3.0 additive): `{ "type": "ANTICIPATING", "candidate_action": "REVEAL_STEP", "candidate_node_id": "node_metrics", "step_index": 0, "confidence": 0.72 }`. Card proposal (0.3.0 additive): `{ "type": "ANTICIPATING", "candidate_action": "SHOW_QA_CARD", "candidate_qa_id": "qa_latency", "confidence": 0.81 }`. | 150–500 ms |
| `STATE_TRANSITION` | `GOTO_NODE` \| `REVEAL_STEP` \| `SHOW_QA_CARD` | `{ "type": "GOTO_NODE", "target_id": "node_metrics", "transition_ms": 450 }` · `REVEAL_STEP` adds `step_index` (integer ≥ 0) | 500–700 ms |
| `MANUAL_OVERRIDE` | `PIN_NODE` \| `FORCE_GOTO` \| `DISMISS_QA` \| `UNDO_LAST_TRANSITION` | `{ "type": "PIN_NODE", "target_id": "node_metrics" }` · `FORCE_GOTO` requires `target_id`; `DISMISS_QA` and `UNDO_LAST_TRANSITION` need only `type` (optional `target_id` allowed) | On demand |
| `ACTIVE_STATE_SYNC` (HUD → router, `D-01`/`D-02`) | `ACTIVE_STATE_SYNC` | `{ "type": "ACTIVE_STATE_SYNC", "state_version": 2, "active_node_id": "node_metrics", "active_step_index": 1, "pinned": false }` — optional `active_qa_id`, `undo_node_id` | On visual state change |

### Semantic rules

- `target_id` for `GOTO_NODE`, `REVEAL_STEP`, `PIN_NODE`, `FORCE_GOTO` is a `topic_id` present in the manifest. `SHOW_QA_CARD` targets a `qa_id`. Anything else is rejected with no visual change (`R-CI-03`).
- `ANTICIPATING` is **HUD-only**. The public renderer must not treat it as a transition candidate until a confirmed `STATE_TRANSITION` arrives (`R-UI-01`).
- **Additive remote step/card proposals (`D-08`, contract `0.3.0`):** legacy node jumps omit `candidate_action` and remain `{ candidate_node_id, confidence }`. Step proposals add `candidate_action: "REVEAL_STEP"` with `candidate_node_id` and `step_index`; card proposals add `candidate_action: "SHOW_QA_CARD"` with `candidate_qa_id`. Every proposal carries `confidence` in `0..1`. Lane A validates the shape, checks target/step against the approved whitelist, binds preview identity and `state_version` locally, drops stale or invalid candidates, and follows Accept-to-Advance: jumps, skipped steps and cards always require explicit confirmation; only the active node's next pending step in guided mode gets the visible ~400 ms countdown (`R-CI-03`, `R-RT-09`, `R-UI-01`).
- **Lane B proposal mapping (`D-08`):** lexical and semantic `REVEAL_STEP` candidates emit the step proposal (`"siguiente punto"` via the global lexical trigger; semantic step decisions target the active node). `mic_qa` question-pattern or semantic matches emit a `SHOW_QA_CARD` proposal for the matched `qa_id`; an off-inventory final question may emit a `SHOW_QA_CARD` proposal only for a manifest-approved fallback card (`qa_fallback`), never an invented card, and produces no proposal without one (`R-CI-04`, `R-AU-02`).
- `UNDO_LAST_TRANSITION` returns the camera to the previous node and triggers the 8–10 s blacklist (`R-RT-07`).
- `transition_ms` is the requested transition duration (proposal example: `450`).
- `TRANSCRIPT_UPDATE` frames share one `segment_id` between partials and the final (`is_final: true`) so the HUD replaces a segment in place instead of appending duplicates; later partials for a finalized `segment_id` are ignored (`R-UI-07`).
- **Visual state authority (`D-01`):** Lane A (HUD) owns the active visual state, syncs projector/HUD windows over `BroadcastChannel`, and emits `ACTIVE_STATE_SYNC` to Lane B after every active node/step, `PIN`, `UNDO` or Q&A change. `state_version` is a strictly increasing integer; Lane B rejects stale or out-of-order versions. `active_node_id`, `active_qa_id` and `undo_node_id` respect the manifest whitelist (`R-CI-03`). `active_step_index` is the count of revealed steps for `active_node_id` (bounded to `0..steps.length`): `0` means no step is revealed, `steps.length` means all are revealed, and the value is also the zero-based index of the next step to reveal. In the example above, `active_step_index: 1` means step `0` is visible and the next pending step is index `1`.
- The MVP trace is a JSON array of executed `STATE_TRANSITION` events in chronological order; no timestamp field is required yet (`R-SC-06`).

## 3. Initial MVP voice triggers

Proposal §11.3 requires three direct verbal triggers in the initial manifest:

| Phrase (verbatim) | Action | Target |
| --- | --- | --- |
| `"veamos los números"` | `GOTO_NODE` | `node_metrics` |
| `"siguiente punto"` | `REVEAL_STEP` | Active node (no `target_id`) |
| `"volver atrás"` | `UNDO_LAST_TRANSITION` | — (undoes last transition) |

`scripts/check_contracts.py` enforces that these three phrases exist in `examples/manifest.example.json`.

## 4. Resolved inconsistencies and pending decisions

Found while turning §8 into schemas; full list in [`07-open-questions-and-risks.md`](./07-open-questions-and-risks.md).

| Topic | Proposal conflict | Working resolution |
| --- | --- | --- |
| Step trigger name | §8.1 example says `"siguiente punto"` → `NEXT_STEP`; §8.2 uses `REVEAL_STEP` | Schema uses `REVEAL_STEP` (`R-SC-05`) |
| Router label | §8.3 ternary says `ADVANCE_NODE`; §8.2 event is `GOTO_NODE` | Internal router label `ADVANCE_NODE` maps to visual event `GOTO_NODE` |
| Event envelope | §8.2 headings name event families (`AUDIO_VAD_STATE`, …) while JSON examples carry only `type` | Message carries only `type`; family names are documentation labels |
| Trigger vs confirmation | §8.1 says `trigger_phrases` force an immediate jump; §6 requires Accept-to-Advance confirmation | **Resolved (`D-03`, 2026-12-16):** all visual advances, including verbal triggers, follow `R-RT-09` (preload candidate in HUD + explicit confirmation); `UNDO` and manual overrides execute immediately |
| Q&A payload keys | §8.1 describes `card_payload` contents in prose only | `title` required; `key_fact`, `visual_asset_url`, `source` are working names (Assumption) |
| Remote step/card proposals | `0.2.0` `ANTICIPATING` carried only `candidate_node_id` + confidence, so `"siguiente punto"` and `mic_qa` matches could not preload in the HUD | **Resolved (`D-08`, 2026-12-16):** additive contract `0.3.0` adds `candidate_action` branches for `REVEAL_STEP` and `SHOW_QA_CARD` while keeping the legacy node shape unchanged |

## 5. Validation

```bash
python3 scripts/check_contracts.py
```

Checks both schemas are valid JSON, validates the example manifest and event sequence, verifies id uniqueness, graph edge targets, whitelist references, the three MVP voice triggers, local Markdown links and agent-guide symlinks.
