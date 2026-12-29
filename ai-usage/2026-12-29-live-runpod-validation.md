# AI Usage Report: Live RunPod validation of the Lane B ASR and router seams

- **Date**: 2026-12-29
- **Human owner**: @Jrgil20 (Jesús)
- **Tool(s)**: OpenCode (live validation and local verification); Perplexity Computer, Standard mode (documentation draft)
- **Model(s)**: DeepSeek V4.1 Flash (OpenCode); not specified for Perplexity Computer
- **Project/Context**: `Jrgil20/live-presenter` (fork of `jeanethS/live-presenter`), PR #14 at `e19e775`, Lane B RunPod seams

## Session objective

Run a minimal-spend live validation of the Lane B `runpod-whisper` ASR and vLLM semantic router seams on real RunPod GPUs, then record the results without code or contract changes (contract `0.3.0` frozen, Lane A untouched).

## Usage

| # | Prompt/instruction (summary) | Generated output (summary) | Accepted as-is |
| --- | --- | --- | --- |
| 1 | OpenCode: run an authorized, minimal-spend live validation of the Whisper and router paths on RunPod. | Created two throwaway Pods (Speaches with `Systran/faster-whisper-small`; vLLM with `Qwen/Qwen2.5-3B-Instruct`), replayed three WAV takes, probed six router utterances, saved four raw JSON files, then terminated both Pods and checked billing. | Raw results kept as recorded |
| 2 | Perplexity Computer: draft the documentation update from the supplied context, raw JSON and current docs. | Drafted the evidence document, this report, and updates to `README.md`, `STATUS.md`, `docs/11-audio-provider-evaluation.md`, `odd/tasks/minimal-mvp-handoff.md` and `ai-usage/INDEX.md`. | Reviewed locally before being applied |

## Human modifications

Human directives: authorized the RunPod spend; limited the update to documentation; required `D-07`, Google and real-key cloud validation to stay pending. The draft was reviewed and applied locally; any edits made in that review are not itemized here.

## Validation performed

- Whisper replay at 1.0× pacing over `take1.wav`–`take3.wav`: 41 final frames, 0 retracted segments, 0 degraded events.
- Semantic router probe over six utterances: 4 `PRELOAD`, 2 `HOLD`; three of the four `PRELOAD` results missed the intended target or abstention.
- An earlier router attempt with the default 2,500 ms timeout returned `HOLD` on two provider timeouts and one provider error.
- `python3 scripts/check_contracts.py` → OK on the drafted documentation applied to `e19e775` with the four raw JSON files in place.
- No `D-07` benchmark was run; WER, precision/recall, false-positive and cost-per-hour metrics remain pending.

## RunPod cost and cleanup

- Pod prices: NVIDIA L4 at $0.69/hr (Whisper) and RTX 4090 at $0.89/hr (router).
- Prepaid balance went from $8.6216280555 to $8.2605618796: about **$0.36** in total.
- Both Pods were terminated; read-backs showed 0 Pods and 0 endpoints.
- An unused serverless endpoint was created and deleted without being invoked or billed. Its template deletion was still reported as pending cleanup by RunPod.

## Resulting artifacts

- Evidence: `apps/lane-b/evidence/2026-12-29-live-runpod-validation.md`, `apps/lane-b/evidence/2026-12-29-live-runpod-whisper-take1.json`, `apps/lane-b/evidence/2026-12-29-live-runpod-whisper-take2.json`, `apps/lane-b/evidence/2026-12-29-live-runpod-whisper-take3.json`, `apps/lane-b/evidence/2026-12-29-live-runpod-router-probe.json`.
- Documentation: `README.md`, `STATUS.md`, `docs/11-audio-provider-evaluation.md`, `odd/tasks/minimal-mvp-handoff.md`, `ai-usage/INDEX.md`, `ai-usage/2026-12-29-live-runpod-validation.md`.

## Evaluation

- **Estimated savings**: Not quantified.
- **Observed limitations**: `faster-whisper-small` produced recognition errors, language drift and glossary-prompt hallucinations; the 3B router model was unreliable for semantic routing. One run per case does not support quality or latency conclusions. The keyed RunPod queue gateway and `/ws/session` were not exercised live.

## Session summary

- **Estimated duration**: Not measured.
- **Key human decisions**: Authorize a minimal-spend live run on throwaway Pods; keep `D-07` **Proposed**; record the results as smoke evidence only.
- **Usage pattern**: Directive — bounded live validation followed by a documentation-only update.
