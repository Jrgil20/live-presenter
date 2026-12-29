# AI Usage Report: Lane B review hardening

- **Date**: 2026-12-29
- **Human owner**: @Jrgil20 (Jesús)
- **Tool(s)**: Perplexity Computer
- **Project/Context**: `Jrgil20/live-presenter`, branch `fix/lane-b-review-hardening` from `2eec528`

## Session objective

Fix the four high-severity Lane B findings of the PR readiness review, each with regression tests. Contract `0.3.0`, Lane A, dependencies and the Medium/Low findings stay unchanged.

## Usage

| # | Prompt/instruction (summary) | Generated output (summary) | Accepted as-is |
| --- | --- | --- | --- |
| 1 | One recognition failure must not crash the server or stop voice for good | Guarded audio pushes; Whisper degrades once per outage and recovers | Pending human review |
| 2 | Malformed URLs must get HTTP 400 | Safe URL parsing for HTTP and WebSocket upgrades | Pending human review |
| 3 | Blank variables must count as unset | Shared environment helper, commented `.env.example` | Pending human review |
| 4 | Each key goes only to its own provider | [Key rules](../apps/lane-b/README.md#which-key-goes-where) for the router and Whisper | Pending human review |

## Human modifications

The human owner set the scope, the required behavior and the exclusions. Review happens after delivery.

## Validation performed

- `python3 scripts/check_contracts.py`, `pnpm -r typecheck`, `pnpm -r test` (495 tests) and the Lane A build pass on Node 22.
- The regression tests for the ASR, URL and key findings were also run against the previous code, where they fail.
- The real server was started with every `.env.example` variable blank and listened only on `127.0.0.1:8787`.

## Evaluation

- **Observed limitations**: only fake or local endpoints were used; no live provider, key or microphone.
