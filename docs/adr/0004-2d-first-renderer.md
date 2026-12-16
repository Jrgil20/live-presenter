# ADR-0004: 2D-first renderer with optional 2.5D aesthetics

- **Status**: Proposed
- **Date**: 2026-12-16

## Context

The visual experience should feel spatial and memorable, but it must run at stable 60 FPS on any laptop without overheating or stalling through HDMI scaling in venue projectors, and it must be buildable in a few hours.

## Decision

Build the interface 2D-first with React + Framer Motion (150–250 ms transitions, `prefers-reduced-motion`, interruptible springs `stiffness 120`, `damping 20`, stagger 60–90 ms). Add a light 2.5D layer (Z-depth cards, parallax, SVG/Canvas edges) and treat R3F/WebGL and small micro-3D accents as optional aesthetics. No heavy GLTF models or shaders in the MVP.

## Alternatives considered

| Option | Pros | Cons | Why rejected |
| --- | --- | --- | --- |
| Full Three.js / R3F 3D world | Strong spatial impact | GPU cost, build time, text legibility, overheat risk | Too risky for MVP and ordinary laptops |
| Pure flat 2D slides | Fastest, simplest | Loses the spatial/live-build differentiator | Not distinctive |
| Pre-rendered video transitions | Cinematic | Not dynamic; cannot adapt to voice | No live composition |

## Consequences

- Positive: smooth on ordinary hardware, fast to build, accessible; visual depth remains via CSS 3D/Z layers and optional WebGL background.
- Negative: less "wow" 3D than a full spatial scene; R3F base layer may need a later performance pass.
- Rules: `R-UI-03`…`R-UI-06`, `R-UI-10`.
