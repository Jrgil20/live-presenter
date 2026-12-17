# ADR-0005: Accept-to-Advance by default

- **Status**: Proposed
- **Date**: 2026-12-16

## Context

Losing control of what is projected creates stage anxiety. Automatic transitions are the product value, but a false trigger can derail a talk. Different speakers want different autonomy levels.

## Decision

Default to **Accept-to-Advance**: the router preloads the candidate privately in the HUD and the speaker confirms with a click, tap or clicker key before the public screen transitions. Automatic advance is allowed only in guided-lane mode with a visible ~400 ms countdown. `UNDO_LAST_TRANSITION` and manual overrides execute immediately.

Remote step proposals use optional zero-based `candidate_step_index` on `ANTICIPATING` (`ADR-0008`, contract `0.3.0`), while node jumps omit the field. Preview identity and `state_version` stay local to the HUD; only the active node's next pending step in guided mode gets the countdown. Jumps and skipped steps always await confirmation; remote `mic_qa` card proposals remain deferred to a separate proposal.

## Alternatives considered

| Option | Pros | Cons | Why rejected |
| --- | --- | --- | --- |
| Full auto everywhere | Hands-free | One bad trigger damages talk; high anxiety | Unsafe default |
| Fully manual everywhere | Total control | No AI navigation value | Loses product thesis |
| Mode-less single policy | Simpler UX | Forced compromise between autonomy and control | Two explicit modes cover both users |

## Consequences

- Positive: trust, speaker remains in command, two clear profiles (free copilot vs guided lane).
- Negative: one extra interaction per transition in default mode; confirmation UI must be fast and unobtrusive.
- Rules: `R-RT-09`; open question C4 about lexical triggers bypassing confirmation (`docs/07-open-questions-and-risks.md`).
