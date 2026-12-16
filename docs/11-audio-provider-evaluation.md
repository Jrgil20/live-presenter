# Audio and Intelligence Provider Evaluation

Source: Lane B D5 provider proposal (2026-12-16) and decision `D-06` in [`10-ai-usage.md`](./10-ai-usage.md). **Status:** Lane B working plan; candidates have not been benchmarked yet. No latency or accuracy numbers on this page are measured results. The shared wire contract is unchanged (`R-SC-01`–`R-SC-05`).

## Candidate matrix for the MVP

| Component | Candidate | Boundary and binding constraints | Current status |
| --- | --- | --- | --- |
| Capture | Web Audio API + `getUserMedia` | Two isolated roles: `mic_presenter` (near-field) and `mic_qa` (push-to-talk). PCM16 mono 16 kHz frames. `echoCancellation: true` and `noiseSuppression: true` mandatory (`R-AU-04`); no `sounddevice`/PortAudio or blocking queue. | Role-isolated capture abstractions ([`streams.ts`](../apps/lane-b/src/audio/streams.ts)) and injectable Web Audio / `MediaStream` bridge with downmix and drift-free resampling ([`web-audio-bridge.ts`](../apps/lane-b/src/audio/web-audio-bridge.ts)) implemented and tested with fakes; live browser microphone verification pending. |
| VAD / segmentation | Silero VAD (candidate) | Replaceable local VAD behind the segmentation interface; emit `LISTENING` with `rms_level` (`R-AU-06`); short overlapping windows and bounded `drop-oldest` buffer; no 20 s chunks or 0.8 s timeout (`D-06`). | Pure TypeScript RMS VAD/segmenter implemented with 20 ms frames, 320 ms windows / 160 ms overlap, 240 ms silence timeout and 4 s max segment; Silero adapter pending. |
| Transcription | AssemblyAI STT 3.7 Realtime variants + Deepgram Nova-3 `language=multi` (A/B candidates, `D-07`) | Streaming multilingual provider behind `AsrProvider`; receives `domain_context`, `glossary_bias` and `languageHint` (`"es" \| "en" \| "auto"`, default `"auto"`); partial/final frames share `segment_id`; Spanish/English code-switching supported; never force `language="es"` (`R-AU-05`, `D-02`). | `SimulatedAsrProvider`, `AssemblyAiAsrProvider`, `DeepgramAsrProvider`, `onStatus` → `RouterEngine` safe-hold, and PCM16 WAV replay harness implemented and tested with fakes; live 3-take benchmark and `D-07` confirmation pending master WAVs and env API keys. |
| Fast lexical lane | Exact phrase/keyword matching + negation/polarity filter | Runs over partial transcripts (`R-RT-01`); preloads candidates for Accept-to-Advance instead of forcing transitions (`R-RT-09`); explicit `UNDO_LAST_TRANSITION` executes immediately. | Labeled corpus ([`labeled-corpus.ts`](../apps/lane-b/src/router/labeled-corpus.ts)), hardened lexical polarity/deferral/quote/rhetorical filters, partial deduplication, partial UNDO deferral, and isolated `mic_qa` → `qa_bank` router ([`qa-router.ts`](../apps/lane-b/src/router/qa-router.ts)) implemented. |
| Semantic lane | Lightweight model with structured JSON output | Provider-agnostic `RouterProvider` (`R-RT-10`); explicit `HOLD`/`UNKNOWN` abstention (`R-RT-02`); no fixed pure-cosine threshold decisions (`R-RT-03`); provider errors/timeouts fail safe to `HOLD`. | `RouterProvider` port, JSON decision validator, sliding window, `RouterEngine` semantic orchestration, `UtteranceArbitrator` (B6) and `TransitionTrace` (`R-SC-06`) implemented; real cloud/SLM model adapter pending. |
| Inventory | In-memory JSON whitelist | Only the approved manifest (`R-CI-02`); whitelist every target and step index before dispatch (`R-CI-03`); no vector database in the MVP for 4 nodes + 3 Q&A cards. | Whitelist, `ActiveStateSyncTracker`, `RouterEngine`/`QaRouter` whitelist gates and `TransitionTrace` whitelist enforcement implemented. |
| Local alternative | Whisper / `faster-whisper` adapter (optional) | Not the primary live ASR; optional adapter only with short overlapping windows, domain prompt and measured latency before claiming results. The old `faster-whisper small` batch PoC is not the live primary (`D-06`). | Pure-TS `LocalWhisperAsrProvider` port ([`local-whisper-asr-provider.ts`](../apps/lane-b/src/asr/local-whisper-asr-provider.ts)) implemented with VAD-gated short overlapping windows, `DropOldestBuffer` and domain prompt; external Python/GPU `faster-whisper` inference worker is not integrated locally and remains pending benchmark. |

**Assumption:** vendor-specific keyphrase/vocabulary-boosting capabilities and exact latency/cost characteristics must be verified during provider evaluation before committing to a concrete adapter. The proposal latency budgets are design targets, not benchmarks (`AGENTS.md`).

## Provider comparison protocol

Compare candidates using the **same bilingual recordings** before selecting an MVP provider:

| Dimension | What to record |
| --- | --- |
| Scenario coverage | Spanish-only, English-only and Spanish/English code-switching ("pipeline", "cold-start", "framework", "fallback"); manifest `glossary_bias` terms; polysemous terms from `domain_context`. |
| Trigger quality | Precision/recall on intended node, step and voice-trigger phrases, including partial utterances and multi-sentence context windows weighted `[0.2, 0.3, 0.5]` (`R-RT-04`). |
| False positives | Negations, irony/counterfactuals, rhetorical questions on `mic_presenter`, passing mentions and off-inventory Q&A questions. Prioritize absence of false positives over raw speed. |
| Transcript stability | Partial→final reconciliation with a stable `segment_id`; no late partial resurrecting a finalized segment (`R-UI-07`, `D-02`). |
| Latency | Measure separately for lexical and semantic lanes, and separately for partial suggestions versus confirmed public transitions; quote only measured runs with their evidence path. |
| Operations | Availability, cost per audio hour, credential handling via environment variables only, and availability of an optional local fallback. |

**Recommendation:** prioritize accuracy and absence of false positives over speed, while still measuring the actual latency of each candidate. Keep the `AsrProvider` and `RouterProvider` boundaries unchanged when swapping providers, and keep manual HUD/keyboard fallback active if a provider fails (`R-AU-07`, `R-RT-10`).

## Current Lane B implementation slice

- Audio/ASR foundations: `SimulatedAsrProvider`, PCM framing, downmix and drift-free resampling (`StatefulLinearResampler`), injectable Web Audio / `MediaStream` bridge (`createDualRoleMediaCapture`, `createBrowserWebAudioTapFactory`) with mandatory `echoCancellation`/`noiseSuppression` and `manual_hud_only` Q&A fallback, pure TS VAD/segmenter, bounded drop-oldest queue, role-isolated capture with PTT, and manifest-to-ASR bias/language propagation.
- Streaming and optional local ASR adapters: `AssemblyAiAsrProvider` (`assemblyai-stt-3-7-realtime` / `-agent`, `turn_order` → stable `segment_id`, `prompt` + `keyterms_prompt`, `UpdateConfiguration`), `DeepgramAsrProvider` (`nova-3` `language=multi`, `language_hint`, repeated `keyterm`, `is_final`/`speech_final`/`UtteranceEnd` reconciliation, mid-stream `Configure`), and pure-TS `LocalWhisperAsrProvider` (injectable `WhisperWindowTranscriber` port, VAD-gated short overlapping windows, `DropOldestBuffer`, domain `initialPrompt`). Provider `degraded` status is wired via `RouterEngine.bindAsrProvider` to safe-hold mode (`R-AU-07`, `R-RT-10`).
- Router stability, Q&A and trace: B1 labeled corpus (`LABELED_TRANSCRIPT_CORPUS`), hardened lexical filters (negations, deferrals, quoted/cited/narrative `"volver atrás"`, ES/EN code-switching, rhetorical questions), per-segment partial deduplication and retraction, isolated `mic_qa` → `qa_bank` `QaRouter` with off-inventory handling (`R-CI-04`) and optional `QaSemanticMatcher` seam, `RouterProvider` port and JSON validation, sliding context window, `RouterEngine` (1,200 ms cooldown, 8–10 s UNDO blacklist, pin suppression, whitelist gate, provider timeout fail-safe), `UtteranceArbitrator` (competing utterance arbitration, delayed >900 ms vs UNDO-invalidated suggestions), and chronological `TransitionTrace` (`R-SC-06`).
- Bilingual replay harness (`D-07`): zero-dependency PCM16 mono 16 kHz WAV codec (`wav.ts`), paced `1.0×` replay runner with injectable `ReplayClock` and separated ASR / lexical / semantic clocks (`replay-harness.ts`), and CLI (`pnpm --filter @live-presenter/lane-b replay`). Smoke-tested offline; live provider benchmark runs remain 0 until master WAVs and env API keys are supplied.

## Verified ASR audit update (2026-12-16)

Official documentation consulted on 2026-12-16:

- **AssemblyAI** (`assemblyai.com/docs/llms/models.md`, last updated 2026-12-11): Universal-Streaming English and Universal-Streaming Multilingual were deprecated on 2026-11-17 and retire on 2027-02-01; their replacement is `assemblyai-stt-3-7-realtime` ($0.30/hr) and `assemblyai-stt-3-7-realtime-agent` ($0.45/hr). The Realtime variant supports 32 languages in one stream with automatic detection and native code switching; streaming uses `wss://streaming.assemblyai.com/v3/ws`, binary PCM chunks (~50 ms), `Turn` messages with monotonic `turn_order`, `end_of_turn` partials/finals, `prompt` (400-character limit on Realtime) and `keyterms_prompt` (100 terms). Official docs confirm `prompt` and `keyterms_prompt` **can be used together on streaming** (mutual exclusion applies to pre-recorded requests). The Realtime variant emits partials about once per second and is not tuned for low-latency end-of-turn decisions; the Agent variant is the one tuned for that.
- **Deepgram** (`developers.deepgram.com/docs/multilingual-code-switching`, `/docs/keyterm`): Nova-3 `language=multi` supports 55 languages, optional repeated `language_hint` biases rather than restricts language detection, and returns word-level `language`/timestamps. `keyterm` supports up to 100 terms / 500 tokens, is available for Nova-3 multilingual, and can be replaced mid-stream via `Configure` on Nova-3 streaming.
- **Speechmatics** (`docs.speechmatics.com`): Melia 1 is a multilingual model with automatic language detection and mid-conversation code-switching; pending direct verification of the report's Melia 1 endpointing/pricing details.

### Corrections and caveats to the audit

1. **Model latency must not be conflated:** third-party 47 ms p50 / 124 ms p95 figures in the audit refer to `assemblyai-stt-3-7-realtime-agent`, not necessarily `assemblyai-stt-3-7-realtime`. Realtime partial cadence (~1/s per official docs) may not fit the `400–800 ms` lexical lane target without benchmarking; test both models against Deepgram Nova-3 multi in the same harness before freezing a winner.
2. **Partials are not telemetry-only:** `R-RT-01` explicitly runs the lexical lane over partial transcripts, and latency masking expects private `ANTICIPATING` feedback before the final transcript. Allowed safe design: partials may preload/show private candidates, but they must not directly commit a public transition; require final stability plus polarity/negation filtering and Accept-to-Advance confirmation (`R-RT-06`, `R-RT-09`).
3. **Current `AsrProvider` surface:** the repository interface in [`apps/lane-b/src/asr/asr-provider.ts`](../apps/lane-b/src/asr/asr-provider.ts) exposes `start(options)`, `stop()`, `pushAudioChunk(chunk)`, `onTranscript(listener)`, `onStatus(listener)` and optional `updateBias(update)`. Provider `degraded` status now drives `RouterEngine` safe-hold mode without changing the shared wire schema. There is no `packages/contracts` package yet (only a workspace placeholder); the normative contract remains [`schemas/`](../schemas/README.md) and [`docs/03-data-contracts.md`](./03-data-contracts.md).
4. **Decision ledger:** `D-06` is already approved in [`10-ai-usage.md`](./10-ai-usage.md). A change of primary provider candidate should be recorded as a new proposed decision (`D-07`), not by overwriting `D-06`, and becomes default only after the local recordings benchmark and joint confirmation.
5. **Evidence status:** zero local provider runs have been executed so far; all latency/WER/false-positive fields remain pending measurement. Do not treat vendor or third-party figures as Live Presenter benchmarks.
6. **Security:** API keys remain server-side (`process.env.*`); browser sessions should receive short-lived tokens or use a backend proxy. Never expose provider keys through `VITE_*`/`NEXT_PUBLIC_*` variables.

## ASR provider audit matrix (documented 2026-12-16)

| Provider / model | Verification status | Streaming, languages and partial/final | Domain bias | Cost / latency status |
| --- | --- | --- | --- | --- |
| AssemblyAI `assemblyai-stt-3-7-realtime` | Official docs verified 2026-12-16 | WS v3, binary PCM ~50 ms, 32 languages auto + native code switching; `Turn` with monotonic `turn_order` and `end_of_turn` partial/final; partials ~1/s; not tuned for low-latency end-of-turn. | `prompt` (400 chars) + `keyterms_prompt` (100 terms) together on streaming; mid-stream `UpdateConfiguration`. | $0.30/hr per official model reference; latency pending local measurement. |
| AssemblyAI `assemblyai-stt-3-7-realtime-agent` | Official docs verified 2026-12-16 | Same WS v3 protocol/32 languages; content-aware/entity-aware turn detection tuned for low-latency end-of-turn decisions; voice agents/IVR. | `prompt` + `keyterms_prompt` together; speaker labels final at turn end. | $0.45/hr; third-party 47 ms p50 / 124 ms p95 final is **not** a Live Presenter benchmark; measure locally. |
| Deepgram `nova-3` `language=multi` | Official docs verified 2026-12-16 | WebSocket `/v1/listen`; 55 languages; repeated `language_hint` biases without restricting; word-level language/timestamps; no native `segment_id` (reconcile `is_final` / `speech_final`). | `keyterm` up to 100 terms / 500 tokens; mid-stream `Configure` replaces keyterms on Nova-3 streaming. | Pricing in audit ($0.35/hr) pending pricing-page confirmation; latency pending local measurement. |
| Speechmatics `melia-1` | Partially verified 2026-12-16 | Real-time WebSocket; Melia 1 multilingual with automatic detection/code-switching and per-word language tags. | `additional_vocab` support reported; endpointing/pricing/limits pending direct docs verification before shortlist decision. | Pending direct verification and local measurement. |
| Google Cloud STT V2 `chirp_3` | Audit claim, not independently re-verified | gRPC streaming only (proxy required in browser); 5-minute stream limit; interim result behavior flagged as risk to validate. | `PhraseSet` + custom prompt; exact limits/behavior pending direct verification. | Reported ~$0.96/hr; pending verification and local measurement. |
| Azure AI Speech | Audit claim, not independently re-verified | SDK WebSocket streaming; Continuous LID reported weak for intra-sentence code-switching; final wording depends on sentence boundaries. | `PhraseListGrammar`; pending direct verification. | Reported ~$1.30/hr with Continuous LID; pending verification and local measurement. |
| Local `faster-whisper` + `whisper_streaming` / `SimulStreaming` | Audit claim; architecture matches `D-06` boundaries | Pseudo-streaming with short overlapping windows + Silero VAD; 99 languages but language drift risk in intra-sentence code-switching unless large model; wrapper synthesizes `segment_id`. | `initial_prompt` (~224 tokens) with glossary/domain summary; hallucination risk on silence must be VAD-gated. | $0 API cost, GPU-dependent latency; optional offline adapter only, never primary in MVP. |

### Evidence record template (fill after running the harness)

```text
Run date: YYYY-MM-DD | Network/RTT to endpoint: ... | Audio: take1.wav, take2.wav, take3.wav (PCM16 16 kHz mono)
```

| Mandatory metric | Operational definition | AssemblyAI `3-7-realtime` / `-agent` | Deepgram `nova-3 multi` | Local `faster-whisper` (optional) |
| --- | --- | --- | --- | --- |
| Trigger precision / recall | Positive manifest trigger phrases (Take 1) | Pending | Pending | Pending |
| False positives on traps | Negations, rhetorical/partial traps (Take 3) | Pending | Pending | Pending |
| Glossary WER | Error on `glossary_bias` terms and polysemy (Take 2) | Pending | Pending | Pending |
| Code-switching WER | Error on Spanish/English mixed segments (Take 2) | Pending | Pending | Pending |
| Partial→final stability | Retraction rate and same `segment_id` continuity | Pending | Pending | Pending |
| ASR partial latency p50/p95 | Audio word end → first partial | Pending | Pending | Pending |
| ASR final latency p50/p95 | Speech end → final event | Pending | Pending | Pending |
| Projected cost/hour | Measured stream time + provider add-ons | Pending | Pending | $0 API (GPU cost) |
| Fail-safe to `HOLD` | Network cut / 429 / timeout > 3 s keeps manual controls active | Pending | Pending | Pending |

Three master takes to record in PCM16 mono 16 kHz WAV and replay at 1.0× pacing:

1. **Take 1 — monolingual blocks + positive triggers (~5 min):** Spanish and English blocks; `"veamos los números"`, `"siguiente punto"`, `"volver atrás"`, `"let's look at the numbers"`, `"next point"`, `"go back"`.
2. **Take 2 — technical code-switching + glossary + polysemy (~5 min):** `"el pipeline usa cold-start y embedding con fallback"`, latency/WebSocket terms, manifest `glossary_bias` terms, `"Chad"` as República del Chad vs colloquial use.
3. **Take 3 — negative traps + rhetorical questions + `mic_qa` (~5 min):** `"hoy no vamos a entrar en métricas de costos"`, `"a diferencia de la arquitectura anterior..."`, `"para volver atrás en la historia"`, `"veamos los números… más adelante"`, `"no pasemos al siguiente punto todavía"`, plus audience questions on a separate `mic_qa` track.

Latency must be instrumented in three separate clocks: ASR transport/engine, lexical matching, and semantic router; never mix router time into ASR latency.

### Replay harness commands (D-07)

Offline smoke check (generates an in-memory PCM16 mono 16 kHz WAV and replays it at `1.0×` virtual clock through `SimulatedAsrProvider`):

```bash
pnpm --filter @live-presenter/lane-b replay -- --smoke --format console
```

Once the three PCM16 mono 16 kHz WAV takes (`take1.wav`, `take2.wav`, `take3.wav`) and provider API keys exist in the environment (never commit recordings or keys):

```bash
# AssemblyAI STT 3.7 Realtime
ASSEMBLYAI_API_KEY="$ASSEMBLYAI_API_KEY" pnpm --filter @live-presenter/lane-b replay -- \
  --provider assemblyai --model assemblyai-stt-3-7-realtime \
  --wav take1.wav --wav take2.wav --wav take3.wav --pacing 1.0 --out evidence-aai-realtime.json

# AssemblyAI STT 3.7 Realtime Agent (A/B)
ASSEMBLYAI_API_KEY="$ASSEMBLYAI_API_KEY" pnpm --filter @live-presenter/lane-b replay -- \
  --provider assemblyai --model assemblyai-stt-3-7-realtime-agent \
  --wav take1.wav --wav take2.wav --wav take3.wav --pacing 1.0 --out evidence-aai-agent.json

# Deepgram Nova-3 multilingual (A/B)
DEEPGRAM_API_KEY="$DEEPGRAM_API_KEY" pnpm --filter @live-presenter/lane-b replay -- \
  --provider deepgram --model nova-3 \
  --wav take1.wav --wav take2.wav --wav take3.wav --pacing 1.0 --out evidence-dg-nova3.json
```

For the isolated `mic_qa` track in Take 3, pass `--role mic_qa --wav take3-qa.wav`.

### Proposed decision for D-07 (pending benchmark)

Evaluate **AssemblyAI `assemblyai-stt-3-7-realtime`** and **AssemblyAI `assemblyai-stt-3-7-realtime-agent`** against **Deepgram `nova-3` (`language=multi`)** on the same three bilingual recordings, with the local **`faster-whisper`** adapter kept optional/offline-only. Score in this order: zero false positives on trap utterances, glossary/code-switch WER, partial→final stability, then measured p95 latency and cost. Route provider errors/timeouts to safe `HOLD` with manual controls active. Keep partials available for private preloading (`R-RT-01`), never as direct public commits; require final stability + polarity filter + Accept-to-Advance (`R-RT-06`, `R-RT-09`).

## Remaining work for this module

1. Record the three bilingual master takes (`take1.wav`, `take2.wav`, `take3.wav`) and run the replay commands above against AssemblyAI and Deepgram with env API keys; fill the evidence table before closing `D-07`.
2. Wire concrete server-side WebSocket transport/credential proxy for production header authentication (keeping keys off browser clients) and verify live browser `getUserMedia` + Web Audio capture on real presenter/Q&A microphones.
3. Implement a real cloud semantic `RouterProvider` adapter (and optional `QaSemanticMatcher`) behind the existing validated JSON ports; optional local SLM later.
4. Connect an external local `faster-whisper` GPU worker behind `WhisperWindowTranscriber` if offline venue support is prioritized, and measure real latency before claiming benchmarks.
5. End-to-end WebSocket event wiring to Lane A once `apps/lane-a` is scaffolded (keeping shared contract `0.2.0` unchanged unless jointly extended under `D3`).
