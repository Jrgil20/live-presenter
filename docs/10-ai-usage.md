# AI Usage and Architectural Decision Ledger

Humans (**Jesús Rodolfo Gil Farías**, Lane B, and **Jeaneth Hernández R. / Jean**, Lane A) own all product, contract and architectural decisions for Live Presenter. AI coding agents (`agy` / Antigravity, Claude Code, OpenCode) act as bounded auditors, contract verifiers and lane-scoped builders governed by [`AGENTS.md`](../AGENTS.md) and [`rules/`](../rules/README.md) (proposal §9.2.5, §11.1).

## 1. Governance & guardrails

| Guardrail | Binding rule |
| --- | --- |
| **Human-led decisions** | AI surfaces ambiguities, options and tradeoffs; humans decide before any contract or code change is applied. No silent assumptions. |
| **Spec & contract freeze first** | Zero application code until working schemas `0.2.0` are frozen jointly by both lanes (`R-SC-01`…`R-SC-03`). |
| **Strict lane isolation** | Lane A agents (frontend/HUD) never edit Lane B surfaces (audio/ASR/router/whitelist) and vice versa without explicit joint agreement (`R-SC-04`). |
| **Deterministic verification** | `python3 scripts/check_contracts.py` must pass (`exit 0`) after every doc or contract change. Unmeasured latency, FPS or accuracy numbers are never claimed as results. |
| **Attribution & transparency** | Log AI-surfaced audit findings, rejected AI proposals and human overrides here to preserve verifiable technical authorship (§9.2.5). |

## 2. Optional companion toolkit (`dev-ai-toolkit`)

**Status:** Optional enhancement — **never required** to clone, validate contracts, or contribute to Live Presenter. All binding project rules, schemas and runbooks are self-contained in [`AGENTS.md`](../AGENTS.md), [`rules/`](../rules/README.md) and [`.agents/skills/live-presenter/SKILL.md`](../.agents/skills/live-presenter/SKILL.md).

Contributors using Claude Code, Antigravity (`agy`) or OpenCode who want portable engineering skills may optionally install [`Jrgil20/dev-ai-toolkit`](https://github.com/Jrgil20/dev-ai-toolkit):

```bash
git clone --recurse-submodules https://github.com/Jrgil20/dev-ai-toolkit
cd dev-ai-toolkit
./install.sh                         # global user-level links, or:
./install.sh --project --stack auto  # local project links (git-ignored)
```

Local toolkit symlinks (`.claude/skills/`, `.claude/agents/`, `.dev-ai-toolkit/`, and external entries under `.agents/skills/*`) are git-ignored so personal paths never leak into commits or break other collaborators' checkouts.

| Optional skill | Useful in Live Presenter for |
| --- | --- |
| `architecture-fitness-functions` | Enforcing Clean Architecture and Lane A / Lane B import boundaries |
| `property-based-testing` | Stress-testing router hysteresis, cooldowns (`R-RT-05`) and UNDO blacklist (`R-RT-07`) |
| `code-review` / `judgment-day` | Structured cross-lane PR reviews before merging contract or core changes |
| `work-unit-commits` | Keeping schema, example and doc updates atomic (`R-SC-02`) |
| `opencode` | Delegating well-scoped mechanical or unit-test tasks |

## 3. Pre-implementation AI audit findings (2026-12-16)

Findings surfaced by cross-checking [`00-proposal-original.md`](./00-proposal-original.md) against [`schemas/manifest.schema.json`](../schemas/manifest.schema.json), [`schemas/ws-events.schema.json`](../schemas/ws-events.schema.json) and `rules/` before writing any application code.

| ID | Finding | Impact | Related rules / files |
| --- | --- | --- | --- |
| `AF-01` | No streaming transcript event exists in [`ws-events.schema.json`](../schemas/ws-events.schema.json), even though §10.2 and `R-UI-07` require bilingual streaming transcript with highlighted active phrases in the HUD. | Lane B cannot stream partial/final transcript text to Lane A without extending the event contract. | `R-UI-07`, `R-SC-05`, [`ws-events.schema.json`](../schemas/ws-events.schema.json) |
| `AF-02` | Live visual state authority is unspecified across *Accept-to-Advance* (`R-RT-09`), Trace Log (`R-SC-06`) and offline/no-backend keyboard fallback (`R-AU-07`). | Must decide whether Lane A HUD owns active visual state (notifying Lane B router) or Lane B backend is the single source of truth. | `R-RT-08`, `R-RT-09`, `R-AU-07`, `R-SC-06` |
| `AF-03` | Lexical trigger precedence (`C4`): §8.1 states `trigger_phrases` force an immediate jump, while §6/§11.1 require Accept-to-Advance confirmation by default. | Changes whether `"veamos los números"` and `"siguiente punto"` emit transitions directly or preload candidates in HUD. | `R-RT-09`, [`07-open-questions-and-risks.md`](./07-open-questions-and-risks.md) |
| `AF-04` | `R-CI-02` forbids loading unapproved manifests in live sessions, but `meta` in [`manifest.schema.json`](../schemas/manifest.schema.json) has no explicit approval field yet. | Decide whether approval lives inside `meta` or as external session state before freezing `0.1.0`. | `R-CI-02`, [`manifest.schema.json`](../schemas/manifest.schema.json) |
| `AF-05` | `voice_trigger` in [`manifest.schema.json`](../schemas/manifest.schema.json) leaves `target_id` optional for `GOTO_NODE` at pure JSON Schema level (currently enforced in [`check_contracts.py`](../scripts/check_contracts.py)), and `transition_ms: 450` (camera flight, `R-UI-02`) should be explicitly distinguished from `150–250 ms` 2D component reveals (`R-UI-03`). | Downstream TypeScript validators (Ajv/Zod) could miss invalid `GOTO_NODE` triggers if relying on JSON Schema alone. | `R-SC-01`, `R-UI-02`, `R-UI-03` |
| `AF-06` | Proposal §7 ("serene public screen") conflicts with §8.2 (`scale: 0.96` preventive zoom during `ANTICIPATING`). | Already resolved normatively by `R-UI-01`: zero public screen movement or flicker during `ANTICIPATING` (private HUD only). | `R-UI-01` |

## 4. Joint decision ledger (Jesús + Jean live session)

Living record of architectural and contract decisions agreed jointly before coding. Once a decision changes a contract or accepts an ADR, update schemas, examples, [`03-data-contracts.md`](./03-data-contracts.md) and [`adr/`](./adr/README.md) in the same commit (`R-SC-02`).

| ID | Topic | Options & tradeoffs | Status | Human decision & owners | Affected files / rules |
| --- | --- | --- | --- | --- | --- |
| `D-01` | Live visual state authority | **A:** Lane A HUD owns active visual state (`BroadcastChannel` `<5 ms`, standalone keyboard fallback `R-AU-07`) and syncs active node/step, `PIN` and `UNDO` back to Lane B router. **B:** Lane B backend is single source of truth over WebSocket (simplifies LAN phone HUD + server Trace Log, requires local fallback duplication in Lane A for `R-AU-07`). | Approved (2026-12-16) | **Option A:** Lane A owns active visual state + `BroadcastChannel` + deterministic sync to Lane B (`Jesús + Jean`) | `R-AU-07`, `R-RT-08`, `R-RT-09`, `R-SC-06`, [`ws-events.schema.json`](../schemas/ws-events.schema.json) |
| `D-02` | Streaming transcript & HUD sync events | Define how Lane B emits partial/final bilingual transcript frames (`AF-01`) and how HUD/router exchange confirmation or active-state sync. | Approved (2026-12-16) | **Approved with additions:** `TRANSCRIPT_UPDATE` with `segment_id` to reconcile partials/finals; `ACTIVE_STATE_SYNC` with monotonic integer `state_version` to prevent race conditions (`Jesús + Jean`) | `R-UI-07`, `R-SC-05`, [`ws-events.schema.json`](../schemas/ws-events.schema.json) |
| `D-03` | Verbal `trigger_phrases` precedence (`C4`), manifest approval (`AF-04`) & open items `C1`–`C7` | Decide whether explicit verbal triggers (`"veamos los números"`, `"siguiente punto"`) bypass Accept-to-Advance or preload in HUD, whether manifest approval lives in `meta`, and confirm `C1`–`C7`. | Approved (2026-12-16) | **Approved complete:** preload + confirmation per `R-RT-09`; approval in `meta` with `approved`, `approved_by`, `approved_at`; `C1`–`C7` confirmed as documented (`Jesús + Jean`) | `R-CI-02`, `R-RT-09`, [`07-open-questions-and-risks.md`](./07-open-questions-and-risks.md) |
| `D-04` | Parallel `pnpm` workspace layout | Isolate shared `packages/contracts`, Lane A and Lane B in `pnpm-workspace.yaml` to prevent Git merge conflicts (`R-SC-04`). | Approved (2026-12-16) | **Approved:** `pnpm-workspace.yaml` with `packages/contracts`, `apps/lane-a`, `apps/lane-b` (`Jesús + Jean`) | `R-SC-04`, `AGENTS.md` |
| `D-05` | Lane reassignment & MVP topology (Jean's D6 recommendations) | Swap owners mid-project; choose deployment topology and latency targets | Approved (2026-12-16) | **Approved:** Jesús takes Lane B (audio/ASR/router/whitelist), Jean takes Lane A (frontend/HUD); MVP is two same-origin windows (`/hud`, `/stage`) on one machine over `BroadcastChannel`, smartphone HUD deferred to next iteration; target budgets `<150 ms` VAD, `400–800 ms` lexical, `1.2–2.5 s` semantic; evaluate Inkling 2 Mini as lightweight AI candidate (`Jesús + Jean`) | `R-SC-04`, `R-UI-08`, `AGENTS.md`, [`02-architecture.md`](./02-architecture.md), [`06-mvp-roadmap.md`](./06-mvp-roadmap.md) |
| `D-06` | Lane B ASR provider & audio capture strategy (audit of `Jrgil20/class-transcription-worker@a7544a9`) | **Old PoC:** `sounddevice` PCM16 mono 16 kHz, `webrtcvad` (0.8 s silence timeout, up to 20 s chunks), `faster-whisper small` int8 CPU batch, forced `language="es"`, no partials/bias/tests. **New approach:** `AsrProvider` port with streaming multilingual provider + domain bias; local Whisper only as optional adapter with short overlapping windows, measured before claiming latency; dual isolated capture with near-field `mic_presenter` + PTT `mic_qa`; fast VAD + bounded drop-oldest buffers; deterministic `SimulatedAsrProvider` and tests first | Approved (2026-12-16) | **Approved as Lane B working decisions:** keep `AsrProvider` boundary; do not use `faster-whisper small` batch as primary live ASR; prefer streaming multilingual ASR with `glossary_bias`/`domain_context` (cloud or streaming local), optional local `faster-whisper` adapter only with short overlap + domain prompt and measured latency; use near-field mic for `mic_presenter` and PTT for `mic_qa` with mandatory `echoCancellation`/`noiseSuppression`; replace old VAD/chunking with fast local VAD, short overlapping windows and bounded drop-oldest queue; implement `SimulatedAsrProvider` (partial/final sharing `segment_id`) + framing/segmentation/role-isolation/glossary/partial→final tests first. Do not copy forced `es`, `webrtcvad`-only VAD, blocking back-pressure, 20 s chunks, or native Python stack into Lane B (`Jesús`) | `R-AU-01`–`R-AU-07`, `R-RT-02`, `R-RT-09`, `R-UI-07`, [`02-architecture.md`](./02-architecture.md), [`apps/lane-b/src/asr/asr-provider.ts`](../apps/lane-b/src/asr/asr-provider.ts) |
| `D-07` | ASR primary provider candidate after official audit | **A:** AssemblyAI `assemblyai-stt-3-7-realtime` (plus `-realtime-agent` A/B) as candidate primary and Deepgram `nova-3` `language=multi` as direct A/B; **B:** Deepgram first; **C:** cloud-only hardcoded. All behind `AsrProvider`; local `faster-whisper` optional offline only. | Proposed (2026-12-16) — pending 3 bilingual recordings benchmark and joint confirmation | **Lane B proposal (Jesús to confirm with Jean):** compare AssemblyAI STT 3.7 Realtime variants vs Deepgram Nova-3 multi on same recordings, prioritizing zero false positives, glossary/code-switch WER, partial→final stability, measured p95 latency and cost; do not overwrite approved `D-06`; no shared schema change | [`11-audio-provider-evaluation.md`](./11-audio-provider-evaluation.md), `R-AU-05`, `R-RT-02`, `R-RT-10` |

## 5. Session log

| Date | Phase / Lane | AI tool | Humans | Summary & verification |
| --- | --- | --- | --- | --- |
| 2026-12-16 | Pre-code contract audit (Shared) | Antigravity (`agy`) | Jesús + Jean | Verified `check_contracts.py` (103 checks), confirmed verbatim parity with `00-proposal-original.md`, logged `AF-01`…`AF-06` and staged `D-01`…`D-04` for joint call resolution. Zero application code written. |
| 2026-12-16 | Pre-code setup (Shared / Lane B) | Antigravity (`agy`) | Jesús + Jean | Selected Option B for initial voice loop (`AsrProvider` port + local/browser + simulated fallback before Deepgram/Whisper) and integrated `Jrgil20/dev-ai-toolkit` as an optional, git-ignored companion toolkit. |
| 2026-12-16 | Pre-code competitive & spec audit (PR #1) | Merged review | Jean + Jesús | Merged [`09-competitive-review.md`](./09-competitive-review.md) (PR #1): documented Aitho/SAYA overlap, stale-confirmation race guard, partial-speech/substring traps (`"veamos los números… más adelante"`, `"para volver atrás en la historia"`), separate lexical vs semantic latency reporting, projector reload recovery and the 3-take / 20-case pilot protocol; kept shared wire contract `0.1.0` unchanged. |
| 2026-12-16 | Pre-code contract resolution (Shared) | OpenCode | Jesús + Jean | Resolved `D-01`–`D-04`: added `TRANSCRIPT_UPDATE` (`segment_id`) and `ACTIVE_STATE_SYNC` (monotonic `state_version`), manifest approval fields in `meta`, resolved `C1`–`C7`, created `pnpm-workspace.yaml`; bumped contract to `0.2.0`; verified `python3 scripts/check_contracts.py`. |
| 2026-12-16 | Lane reassignment (Shared) | OpenCode | Jesús + Jean | Recorded `D-05`: Jesús owns Lane B (audio/router/whitelist), Jean owns Lane A (frontend/HUD); MVP topology is two same-origin windows `/hud` + `/stage` via `BroadcastChannel` with smartphone HUD deferred. |
| 2026-12-16 | Lane B ASR audit (Lane B) | OpenCode subagent (explore) | Jesús | Audited public `Jrgil20/class-transcription-worker@a7544a9`: faster-whisper `small` int8 batch, 16 kHz mono sounddevice capture, webrtcvad aggressive, forced `language="es"`, no partials/bias/tests; no local Whisper project found. Recorded `D-06` decisions for `AsrProvider`, multilingual streaming + bias, near-field dual capture, VAD/chunking replacement, and deterministic simulated provider first. |
| 2026-12-16 | MVP roadmap (PR #2) | Codex | Jean | Aligned the plan with contract 0.2.0 and the Lane B slice. Jean chose Copilot with optional guided steps, versioned previews, inventory fingerprinting and tolerance for voice suggestions over 900 ms. Candidate transport remains subject to joint review. Checked contracts, Lane B typecheck and 19 tests with simulated ASR. |
| 2026-12-16 | Lane B provider evaluation plan (Lane B) | OpenCode | Jesús | Documented D5 candidate matrix, binding constraints and same-recordings bilingual evaluation protocol in [`11-audio-provider-evaluation.md`](./11-audio-provider-evaluation.md): Web Audio API capture, Silero VAD candidate, Deepgram Nova multilingual behind `AsrProvider`, lexical + RouterProvider semantic lanes, in-memory manifest whitelist without a vector DB in the MVP, optional local Whisper adapter. No measured benchmarks claimed. |
| 2026-12-16 | Lane B audio/ASR implementation slice | OpenCode | Jesús | Implemented deterministic `SimulatedAsrProvider`, pure TS VAD/segmenter, bounded drop-oldest buffer, role-isolated PCM16 capture with PTT, mandatory audio constraints and manifest bias/language propagation. Verified `pnpm --filter @live-presenter/lane-b typecheck`, `pnpm --filter @live-presenter/lane-b test` and `python3 scripts/check_contracts.py`. |
| 2026-12-16 | Lane B router stability slice | OpenCode | Jesús | Implemented `RouterProvider` port and structural JSON decision parser, sliding context window weights `[0.2, 0.3, 0.5]`, and `RouterEngine` with lexical/semantic orchestration, 1,200 ms cooldown, 8–10 s UNDO blacklist, pin suppression, whitelist gate and provider timeout fail-safe to `HOLD`. Verified Lane B typecheck/tests and contract checks. |
| 2026-12-16 | ASR provider audit verification (Lane B) | OpenCode | Jesús | Verified official AssemblyAI and Deepgram documentation (2026-12-16): Universal-Streaming deprecation/replacements, streaming `prompt`+`keyterms_prompt` compatibility, `turn_order` protocol, Deepgram Nova-3 multi/`language_hint`/`keyterm` limits and mid-stream updates. Corrected audit caveats (realtime vs agent latency, partials only private preloads, current `AsrProvider` surface, no `packages/contracts` package, evidence still 0 runs) and recorded proposed `D-07` in [`11-audio-provider-evaluation.md`](./11-audio-provider-evaluation.md). |
| 2026-12-16 | ASR streaming adapters slice (Lane B) | OpenCode | Jesús | Added `AssemblyAiAsrProvider` and `DeepgramAsrProvider` behind `AsrProvider` with injected WebSocket transport, provider status events (`connecting`/`listening`/`degraded`/`stopped`), `domain_context`/`glossary_bias`/`languageHint` propagation, partial→final `segment_id` reconciliation and bias updates. Verified Lane B typecheck/tests (33 tests) and contract checks. |

### Entry template (copy for new sessions)

```markdown
| YYYY-MM-DD | <Phase / Lane A \| Lane B \| Shared> | <Agent / Model> | <Owner(s)> | <What AI did, what humans decided or overrode, verification command & result> |
```
