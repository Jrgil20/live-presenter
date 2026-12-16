# ADR-0002: Dual-stream audio without room diarization

- **Status**: Proposed
- **Date**: 2026-12-16

## Context

The router must distinguish the presenter's speech (which navigates nodes/steps) from audience questions (which should surface Q&A cards). Room diarization in a live venue is noisy, fragile and adds latency.

## Decision

Use two isolated streams with one routing destination each: `mic_presenter` (near speaker microphone) drives nodes and steps only; optional `mic_qa` (handheld or push-to-talk) routes only to the Q&A bank. No diarization. Without `mic_qa`, Q&A is triggered manually from the HUD. Capture enables `echoCancellation: true` and `noiseSuppression: true`.

## Alternatives considered

| Option | Pros | Cons | Why rejected |
| --- | --- | --- | --- |
| Single mic with speaker diarization | One microphone | Error-prone in noisy rooms; latency; rhetorical questions confuse routing | Unreliable on stage |
| Single mic without separation | Simplest | Audience questions trigger navigation; presenter Q&A gets mixed | Wrong routing |
| Push-to-talk only for everything | Deterministic | Kills hands-free navigation value | Loses core experience |

## Consequences

- Positive: deterministic procurement, low latency, no diarization dependency; strict privacy boundary between lanes.
- Negative: needs a second mic or manual HUD trigger for Q&A; speaker must not speak into `mic_qa`.
- Rules: `R-AU-01`…`R-AU-07`.
