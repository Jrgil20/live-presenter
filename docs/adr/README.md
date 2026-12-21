# Architecture Decision Records

One decision per ADR, using the template in the project conventions. ADRs are **Proposed** unless noted because the source proposal is at concept stage; accept each one when the MVP validates it or both lanes explicitly agree. Accepted ADRs are not edited; supersede them with a new numbered ADR.

| ADR | Decision | Status |
| --- | --- | --- |
| [0001](./0001-precompute-offline-route-live.md) | Pre-compute assets offline and route live; no live asset generation (Zero Unseen Flows) | Proposed |
| [0002](./0002-dual-stream-audio-without-diarization.md) | Isolate audio by role (`mic_presenter` / optional `mic_qa`), no room diarization | Proposed |
| [0003](./0003-two-lane-router-with-abstention.md) | Two-lane semantic router with explicit `HOLD`/`UNKNOWN` abstention over pure cosine thresholds | Proposed |
| [0004](./0004-2d-first-renderer.md) | 2D-first React + Framer Motion renderer with optional 2.5D/WebGL aesthetics | Proposed |
| [0005](./0005-accept-to-advance.md) | Accept-to-Advance as default; auto-advance only in guided lane with visible countdown | Proposed |
| [0006](./0006-router-provider-port.md) | Provider-agnostic `RouterProvider`: cloud API in MVP, local offline SLM later | Proposed |
| [0007](./0007-broadcastchannel-and-keyboard-fallback.md) | Same-machine `BroadcastChannel` sync plus always-on keyboard fallback controls | Proposed |
| [0008](./0008-step-candidate-in-anticipating.md) | Optional `candidate_step_index` in `ANTICIPATING`, so "siguiente punto" reaches the HUD as a suggestion | Accepted (2026-12-16) |
