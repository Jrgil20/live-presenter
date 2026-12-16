# ADR-0007: BroadcastChannel sync and always-on keyboard fallback

- **Status**: Proposed
- **Date**: 2026-12-16

## Context

Independent public-screen and HUD windows must share state with imperceptible latency without standing up a complex server, and the show must not stall if network, ASR or the router fails. The main laptop may be occupied mirroring to the projector, so a phone HUD over LAN is also desired.

## Decision

Use the native `BroadcastChannel` API to sync the projector window and HUD window/tab on the same machine (under 5 ms). Keep numeric keys `1..4`, Q&A keys `Q1..Q3`, and `Z`/`Backspace` for UNDO always active in the HUD, plus voice triggers `"veamos los números"`, `"siguiente punto"`, `"volver atrás"`. A responsive HUD over LAN WebSocket is supported for phone use.

## Alternatives considered

| Option | Pros | Cons | Why rejected |
| --- | --- | --- | --- |
| WebSocket server as only sync path | One transport everywhere | Extra server dependency; LAN latency/failure risk on same machine | Overkill for same-machine windows |
| One window with presenter overlay | Fewer moving parts | Mixes private/public surfaces; cannot project clean public screen from same screen | Leaks HUD on projector |
| Manual-only control | Zero infra | Loses voice navigation value | Not the product |

## Consequences

- Positive: zero-latency same-machine sync, offline resilience via keyboard, phone HUD path.
- Negative: two sync mechanisms to test; BroadcastChannel is browser-tab scoped and needs documented launch setup.
- Rules: `R-UI-08`, `R-UI-09`, `R-AU-07`.
