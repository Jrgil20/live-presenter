# Audio and ASR

**Prefix:** `R-AU` · **Source:** proposal §3, §6, §11.1, §11.3

Audio capture is split by role, not by speaker diarization. Each microphone has exactly one routing destination.

| ID | Rule | Source |
| --- | --- | --- |
| `R-AU-01` | **Presenter stream isolation.** `mic_presenter` (near speaker microphone) drives topic node transitions and `REVEAL_STEP` advances only. It ignores rhetorical questions. | §3, §6 |
| `R-AU-02` | **Q&A stream isolation.** At most one optional audience microphone, `mic_qa` (handheld or push-to-talk), routes exclusively to `qa_bank` matching. No room diarization. | §3, §6, §11.2 |
| `R-AU-03` | **Manual Q&A fallback.** If `mic_qa` is absent or fails, Q&A is triggered only manually from the HUD or a phone HUD control. Never silently route `mic_presenter` audio into the Q&A lane. | §3, §6, §11.1 |
| `R-AU-04` | **Echo and noise protection.** `getUserMedia` requests `echoCancellation: true` and `noiseSuppression: true` on every capture stream to prevent speaker feedback loops. | §11.3 |
| `R-AU-05` | **Bilingual streaming ASR with domain bias.** Transcription is incremental and low latency, using keyphrase prompting or vocabulary boosting fed from `meta.glossary_bias` and key entities. Single-language-only configurations are invalid: Spanish/English code-switching (for example "pipeline", "cold-start", "framework", "fallback") must be supported with explicit audio-model bias. | §6, §5.9 |
| `R-AU-06` | **Local VAD in the 0–150 ms band.** Voice activity detection (Silero VAD or equivalent local VAD) emits `LISTENING` with an `rms_level` for visual micro-pulse feedback. | §3, §7, §8.2 |
| `R-AU-07` | **Graceful degradation.** If the network, ASR or router fails, manual HUD/keyboard controls stay active (`1..4` nodes, `Q1..Q3` cards, `Z`/`Backspace` undo). The presentation never gets stuck. | §11.3 |

## Non-goals

- No multi-speaker diarization in the room.
- No voice cloning, TTS or live audio generation.
- No second presenter stream for Q&A in the MVP.
