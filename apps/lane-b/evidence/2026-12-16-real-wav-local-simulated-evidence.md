Evidence generated from `runWavReplay` reports (D-07). Unmeasured metrics stay `Pending`; latency values are measured replay timings, not vendor claims.

| Mandatory metric | Operational definition | simulated | simulated (mic_qa) |
| --- | --- | --- | --- |
| Trigger precision / recall | Positive manifest trigger phrases (Take 1) | Pending | Pending |
| False positives on traps | Negations, rhetorical/partial traps (Take 3) | Pending | Pending |
| Glossary WER | Error on `glossary_bias` terms and polysemy (Take 2) | Pending | Pending |
| Code-switching WER | Error on Spanish/English mixed segments (Take 2) | Pending | Pending |
| Partial→final stability | Retraction rate and same `segment_id` continuity | 0/9 segments retracted (0%), late partials: 0, partials: 12, finals: 9 | 0/2 segments retracted (0%), late partials: 0, partials: 0, finals: 2 |
| ASR partial latency p50/p95 | Audio word end → first partial | p50 0.01 ms / p95 0.159 ms (n=12) | Pending |
| ASR final latency p50/p95 | Speech end → final event | p50 0.012 ms / p95 0.045 ms (n=9) | p50 0.031 ms / p95 0.257 ms (n=2) |
| Projected cost/hour | Measured stream time + provider add-ons | Pending | Pending |
| Fail-safe to `HOLD` | Network cut / 429 / timeout > 3 s keeps manual controls active | Pending | Pending |

### Replay harness summary

| Replay harness metric | simulated | simulated (mic_qa) |
| --- | --- | --- |
| Reports / takes | 3 (../../scratch/take1.wav, ../../scratch/take2.wav, ../../scratch/take3.wav) | 1 (take3-qa.wav) |
| Audio replayed | 164858.938 ms, 3299 chunks | 26878.313 ms, 538 chunks |
| ASR frames / segments | partials=12, finals=9, segments=9, retractions=0, latePartials=0, degraded=0 | partials=0, finals=2, segments=2, retractions=0, latePartials=0, degraded=0 |
| ASR delivery latency p50/p95 | p50 0.01 ms / p95 0.083 ms (n=21) | p50 0.031 ms / p95 0.257 ms (n=2) |
| Lexical/QA clock | evaluations=21, preloads=3, undos=3, holds=15, qaPreloads=0, qaOffInventory=0, processing=p50 0.131 ms / p95 1.254 ms (n=21) | evaluations=2, preloads=0, undos=0, holds=0, qaPreloads=1, qaOffInventory=1, processing=p50 0.237 ms / p95 0.889 ms (n=2) |
| Semantic clock | evaluations=0, preloads=0, holds=0, unknowns=0, processing=Pending | evaluations=0, preloads=0, holds=0, unknowns=0, processing=Pending |
