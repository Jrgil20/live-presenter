# Rules

Normative invariants for Live Presenter. They derive from the original proposal ([`docs/00-proposal-original.md`](../docs/00-proposal-original.md)) and are binding for every lane, agent and test. When a rule conflicts with prose in `docs/`, the rule wins.

Each rule has a stable ID. Reference the ID in code comments, tests and PR descriptions (for example `// R-RT-05`).

| Rule file | Prefix | Concern |
| --- | --- | --- |
| [`closed-inventory.md`](./closed-inventory.md) | `R-CI` | Zero Unseen Flows, whitelist, domain anchoring, off-inventory fallback |
| [`audio-and-asr.md`](./audio-and-asr.md) | `R-AU` | Dual-stream capture, ASR bias, code-switching, manual fallback |
| [`router-stability.md`](./router-stability.md) | `R-RT` | Two-lane router, abstention, hysteresis, polarity, cooldowns, Accept-to-Advance |
| [`live-visuals.md`](./live-visuals.md) | `R-UI` | Public screen vs HUD, latency masking, 2D-first performance, controls |
| [`shared-contracts.md`](./shared-contracts.md) | `R-SC` | Manifest + event contract, lane ownership, trace log, scope discipline |

## Adding a rule

1. Add the rule to the matching file with the next free ID.
2. Link the proposal section it comes from, or mark it `Assumption:`.
3. Update the affected doc and, if the contract changes, the schema and example in the same commit (`R-SC-02`).
