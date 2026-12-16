# Glossary

Bilingual reference for collaborators, docs and test names. Code identifiers and JSON keys stay in English; spoken trigger phrases stay verbatim in Spanish.

| English (code/docs) | Español (propuesta) | Meaning |
| --- | --- | --- |
| Scene manifest (`manifest.json`) | Manifiesto de escena | Pre-compiled offline JSON with meta, topic nodes, steps and Q&A bank |
| Topic node | Nodo temático | Pre-generated visual block/topic in the scene graph |
| Step | Paso / sub-elemento revelable | Progressive sub-block inside a node (`steps[]`) |
| Semantic anchors | Anclajes semánticos | Key phrases/summary used to match speech to a node |
| Voice trigger | Detonador verbal | Deterministic spoken phrase mapped to an action |
| Q&A bank | Banco de Q&A | Indexed question patterns with pre-approved answer cards |
| Q&A card | Tarjeta Q&A | Pre-rendered backup visual for an expected question |
| Closed inventory / Zero Unseen Flows | Inventario cerrado | Policy: live system only uses pre-approved manifest assets |
| Lexical lane | Carril léxico | Fast exact trigger lane (~400–800 ms) |
| Semantic lane | Carril semántico | Contextual classification lane (~1.2–2.5 s) |
| `HOLD` / `UNKNOWN` | Abstención | Router states that leave the visual state untouched |
| Hysteresis | Histéresis | Stability mechanisms (window, cooldown, blacklist, polarity) against jitter |
| Live build | Ensamblaje progresivo | Progressive reveal/assembly of blocks as the speaker talks |
| `ANTICIPATING` | Anticipación | Private HUD state showing a preloaded candidate |
| Accept-to-Advance | Confirmación explícita | Default policy: speaker confirms preloaded candidate before advancing |
| Guided lane | Carril guiado / ancla estructural | Semi-linear mode with HUD map and countdown auto-advance |
| HUD | Vista de ponente | Speaker's private control and teleprompter view |
| Speaker surface | Pantalla pública | Audience-facing minimalist canvas |
| `UNDO_LAST_TRANSITION` | Deshacer | Return to previous node and blacklist the reverted node 8–10 s |
| Trace log | Registro de traza | Chronological record of executed transitions for post-session rebuild |
| `RouterProvider` | Proveedor del router | Provider-agnostic port for cloud MVP or local offline inference |
