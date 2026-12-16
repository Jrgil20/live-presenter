# Live Visuals and HUD

**Prefix:** `R-UI` · **Source:** proposal §7, §8.2, §10.2, §11.1, §11.3

The public screen is serene and 2D-first; all uncertainty is shown privately in the speaker HUD.

| ID | Rule | Source |
| --- | --- | --- |
| `R-UI-01` | **Private anticipation only.** `ANTICIPATING` feedback (highlighted edges, candidate node, pre-visualization) appears only in the speaker HUD. The public screen performs no text change, no flicker and no camera move until a confirmed `GOTO_NODE`, `REVEAL_STEP` or `SHOW_QA_CARD`. | §7, §10.2 |
| `R-UI-02` | **Latency-masking state machine.** `0–150 ms` `LISTENING` (VAD active, volume micro-pulse on active node border or background graph); `150–500 ms` `ANTICIPATING` (private HUD only); `500–700 ms` `TRANSITIONING` (confirmed camera flight + progressive reveal). | §7 |
| `R-UI-03` | **2D-first rendering.** React + Framer Motion with 150–250 ms transitions is the primary renderer. 2.5D/R3F/WebGL is an optional aesthetic layer, not required for MVP. | §7, §11.1 |
| `R-UI-04` | **60 FPS and reduced motion.** Target stable 60 FPS on ordinary laptops without overheating or HDMI scaling stalls. Respect `prefers-reduced-motion`. | §7 |
| `R-UI-05` | **Spring choreography.** Camera/node transitions use interruptible springs (`stiffness: 120`, `damping: 20`). Internal blocks enter in cascade with a `60–90 ms` stagger per element (live-build effect). | §7 |
| `R-UI-06` | **Pre-mount before the talk.** Pre-mount or pre-load all manifest nodes in a virtual pool / visibility LOD before the session starts to avoid frame drops when focusing distant nodes. | §7 |
| `R-UI-07` | **Public screen vs speaker HUD.** The public screen is a minimalist 2.5D canvas with live-build reveals and Q&A backup cards, with zero teleprompter or technical controls. The HUD shows the interactive graph map, bilingual streaming transcript with active phrases highlighted, private `ANTICIPATING` candidate, pending `steps[]` indicator, prominent `UNDO`, and `PIN` / force controls; it must work responsively on a phone over LAN WebSocket. | §10.2 |
| `R-UI-08` | **Same-machine sync.** Public screen and HUD on the same machine sync via `BroadcastChannel` in under 5 ms, without a complex server. | §11.3 |
| `R-UI-09` | **Always-available manual controls.** Keyboard `1..4` jumps to nodes, `Q1..Q3` shows Q&A cards, `Z` and `Backspace` trigger `UNDO_LAST_TRANSITION`; the HUD exposes `PIN_NODE`, `FORCE_GOTO`, `DISMISS_QA`, `UNDO_LAST_TRANSITION`. These work even if network/ASR fails. | §8.2, §11.2, §11.3 |
| `R-UI-10` | **MVP visual ceiling.** No complex GLTF models or heavy shaders. 2.5D cards with Z-depth, parallax, SVG/Canvas graph edges and small micro-3D accents inside key cards are enough. | §7, §11.1 |

## MVP controls reference

| Input | Event |
| --- | --- |
| Keys `1`–`4` | `FORCE_GOTO` / direct node selection |
| Keys `Q`, `Q1`–`Q3` (HUD) | `SHOW_QA_CARD` for the matching `qa_id` |
| Keys `Z`, `Backspace` | `UNDO_LAST_TRANSITION` |
| Voice "veamos los números" | `GOTO_NODE` → `node_metrics` |
| Voice "siguiente punto" | `REVEAL_STEP` on the active node |
| Voice "volver atrás" | `UNDO_LAST_TRANSITION` |

See `docs/05-ux-hud-and-choreography.md` for full details.
