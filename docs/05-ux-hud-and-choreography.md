# UX, HUD and Choreography

Source: proposal §5.5, §7, §8.2, §10.2, §10.3, §11.1, §11.3. Rules: `R-UI-01`…`R-UI-10`.

## Two surfaces

| Surface | Audience | Requirements |
| --- | --- | --- |
| **Public screen** (audience / projector) | Audience | Minimalist, elegant 2.5D canvas; progressive live-build assembly; fluid camera transitions; instant Q&A backup cards; **no teleprompter traces or technical controls**; serene during `ANTICIPATING` (`R-UI-01`) |
| **Speaker HUD** (laptop / phone) | Speaker | Interactive node map; bilingual streaming transcript with active phrases highlighted; private `ANTICIPATING` candidate preview; pending `steps[]` indicator; prominent `UNDO` button; `PIN` and force controls |

Same-machine windows sync via `BroadcastChannel` in under 5 ms (`R-UI-08`): MVP runs two same-origin windows, `/hud` and `/stage`, on one machine with extended displays. A phone HUD over LAN is deferred to the next iteration.

## Operation modes

| Mode | Navigation | Auto-advance | HUD focus |
| --- | --- | --- | --- |
| **Co-Piloto Libre (non-linear)** | Speaker moves freely between nodes; AI tracks voice and composes the stage | Off: Accept-to-Advance confirmation by default | Candidate, transcript, undo/pin |
| **Carril Guiado / Ancla Estructural (semi-linear)** | Topic tree acts as route map/teleprompter anchor; reactive Q&A cards appear without breaking the base sequence | Allowed with visible ~400 ms countdown | Topic tree, suggested next node, key notes, countdown |

## Latency-masking choreography

Design target: end-to-end `VAD → ASR → router` in 500–700 ms, perceived latency under 100 ms.

| Window | State | Public screen | Speaker HUD |
| --- | --- | --- | --- |
| **0–150 ms** (phrase start) | `LISTENING` (VAD active) | Micro-pulse reactive to voice volume on active node border or background network; no text change yet | Transcript begins; listening indicator |
| **150–500 ms** (partial transcript + embedding) | `ANTICIPATING` (pre-intent detected) | **Private feedback only — public screen stays serene**; no flicker | Highlighted edges, candidate node, private pre-visualization; in guided mode the ~400 ms countdown when auto-advance is armed |
| **500–700 ms** (router confirmation + hysteresis) | `TRANSITIONING` (`GOTO_NODE` / `REVEAL_STEP` / `SHOW_QA_CARD`) | Spring camera flight (`stiffness: 120`, `damping: 20`) to the confirmed node; internal blocks reveal in cascade (stagger 60–90 ms per element) | Active node and pending steps update |

### Fluidity rules

- **Interruptible springs:** if the speaker changes direction ~400 ms into a transition, spring physics (Framer Motion / `maath` `damp3` in R3F) redirect the trajectory without cuts or abrupt jumps (`R-UI-05`).
- **Pre-load and pre-mount:** all manifest nodes are mounted in a virtual pool or visibility LOD before the presentation to avoid frame drops when focusing distant nodes (`R-UI-06`).
- **Performance target:** stable 60 FPS on ordinary laptops without overheating or HDMI scaling stalls (`R-UI-04`).
- **Reduced motion:** honour `prefers-reduced-motion` with shortened/faded transitions instead of large camera flights (`R-UI-04`).
- **MVP visual ceiling:** 2.5D cards with Z depth, parallax, SVG/Canvas graph edges and small micro-3D accents inside key cards; no complex GLTF models or heavy shaders (`R-UI-10`).

## Controls and fallbacks

| Input | Effect | Rule |
| --- | --- | --- |
| HUD click/tap/clicker key | Confirm preloaded `ANTICIPATING` candidate (Accept-to-Advance) | `R-RT-09` |
| Keys `1`–`4` | Direct jump to topic node (`FORCE_GOTO`) | `R-UI-09` |
| Keys `Q1`–`Q3` (or `Q` flow) | Show matching Q&A card (`SHOW_QA_CARD`) | `R-UI-09` |
| Keys `Z`, `Backspace` | `UNDO_LAST_TRANSITION` + 8–10 s blacklist of reverted node | `R-RT-07`, `R-UI-09` |
| HUD `PIN_NODE` | Pin the active node; ignore automatic transitions | `R-UI-09` |
| HUD `FORCE_GOTO` | Force a jump to a whitelisted node | `R-UI-09` |
| HUD `DISMISS_QA` | Hide the active Q&A card | `R-UI-09` |
| Voice `"veamos los números"` | Preload `node_metrics` candidate; confirm to jump (`R-RT-09`) | §11.3, `D-03` |
| Voice `"siguiente punto"` | Preload next step in active node; confirm to reveal (`R-RT-09`) | §11.3, `D-03` |
| Voice `"volver atrás"` | Undo last transition immediately | §11.3, `D-03` |
| Manual HUD Q&A trigger | Q&A without `mic_qa` | `R-AU-03` |

Remote step proposals (`ADR-0008`, contract `0.3.0`) arrive privately as `ANTICIPATING` events: without `candidate_step_index` they propose a node jump (`candidate_node_id`), and with optional zero-based `candidate_step_index` they propose revealing that step of `candidate_node_id`, together with `confidence`. The HUD validates target/step against the approved whitelist, drops suggestions when the node is inactive, the step is already visible or out of bounds, or a card is open, keeps preview identity and `state_version` local, and never infers a missing target. The public screen changes only after confirmation (`R-UI-01`, `R-RT-09`); in guided mode only the active node's next pending step receives the visible ~400 ms countdown. Remote `mic_qa` card proposals remain deferred to a separate proposal.

Keyboard and HUD controls stay active when network, ASR or router fails (`R-AU-07`).

## Trust policy (Human-in-the-loop vs Full Auto)

Default: the system enhances the speaker and never sabotages a real talk (`R-RT-09`). Suggestion and pre-loading are transparent in the HUD, but changing the node requires explicit confirmation when certainty is moderate; only guided-lane mode allows the visible countdown auto-advance.

## Validation: "Wizard of Oz" paper test

Before building ASR/WebSocket infrastructure, validate human dynamics: simulate a 3–5 minute talk where an observer manually triggers canvas transitions from the keyboard while the speaker presents and takes questions. Measure naturalness, rhythm and on-stage confidence (§10.4). Frontend keyboard simulation (`1..4`, `Q` shortcuts) is expected to be usable from minute 30 of the MVP session (§11.2).
