# Live RunPod smoke validation (2026-12-29)

**Scope:** live smoke validation of the two Lane B RunPod/OpenAI-compatible seams added in `62af747`: the Whisper ASR path (`/v1/audio/transcriptions`) and the semantic router path (`/v1/chat/completions`). Source state: `e19e775` (head of PR #14), contract `0.3.0` unchanged, no code changes.

**This is not a benchmark.** It shows that the adapters work against real remote GPU endpoints and records what two small models returned. It provides no WER, precision/recall, false-positive rate, cost per audio hour or provider comparison, and makes no production-readiness claim. `D-07` stays **Proposed** and its benchmark stays **Pending**.

## Live deployment

Two throwaway RunPod Pods, called from the local machine through the RunPod HTTPS proxy. Both have been terminated, so the URLs no longer resolve to a running service.

| | Whisper ASR | Semantic router |
| --- | --- | --- |
| Pod | `lp-whisper-pod` (`ld3srev43gbooy`) | `lp-router-vllm-pod` (`88qk4gqb80wqw0`) |
| Engine | Speaches (OpenAI-compatible `faster-whisper` server) | vLLM (OpenAI-compatible server) |
| Image | `ghcr.io/speaches-ai/speaches:latest-cuda` | `vllm/vllm-openai:v0.32.0` |
| GPU | NVIDIA L4 24 GB | NVIDIA GeForce RTX 4090 24 GB |
| Cloud / data center | SECURE / EU-RO-1 | SECURE / not recorded |
| Hourly price | $0.69/hr | $0.89/hr |
| Model | `Systran/faster-whisper-small` | `Qwen/Qwen2.5-3B-Instruct` (served as `qwen2.5-3b-instruct`) |
| Base URL | `https://ld3srev43gbooy-8000.proxy.runpod.net/v1` | `https://88qk4gqb80wqw0-8000.proxy.runpod.net/v1` |

vLLM container arguments:

```text
Qwen/Qwen2.5-3B-Instruct --served-model-name qwen2.5-3b-instruct --max-model-len 4096 --gpu-memory-utilization 0.90 --enforce-eager --port 8000 --host 0.0.0.0
```

**Setup note:** Speaches does not download models on demand. The first transcription request returned HTTP 404 (`Model 'Systran/faster-whisper-small' is not installed locally`) until the model was installed with `POST /v1/models/Systran%2Ffaster-whisper-small` (7.2 s).

## Whisper ASR replay

### Configuration and command

```bash
ASR_PROVIDER=runpod-whisper
WHISPER_BASE_URL=https://ld3srev43gbooy-8000.proxy.runpod.net/v1
WHISPER_MODEL=Systran/faster-whisper-small
WHISPER_EMIT_PARTIALS=false
WHISPER_TIMEOUT_MS=120000
```

Run once per take (`N` = 1, 2, 3) over the existing 16 kHz mono recordings in the git-ignored `scratch/` directory; local absolute paths are replaced with placeholders:

```bash
pnpm --filter @live-presenter/lane-b replay -- --provider runpod-whisper \
  --wav <repo-root>/scratch/takeN.wav --allow-warnings --pacing 1.0 \
  --format json --out <output-dir>/live-whisper-takeN.json
```

Preflight flagged clipping in these takes, which was accepted with `--allow-warnings`. The path exercised was `createAsrProviderFromEnv` → `LocalWhisperAsrProvider` (raw-PCM VAD) → `OpenAiWhisperTranscriber` → remote GPU.

### Results per take

| Metric | take1 | take2 | take3 |
| --- | --- | --- | --- |
| Audio duration | 36.478 s | 75.518 s | 52.862 s |
| Elapsed (1.0× pacing) | 38.426 s | 77.387 s | 54.889 s |
| Final / partial frames | 9 / 0 | 19 / 0 | 13 / 0 |
| Retracted segments | 0 | 0 | 0 |
| Degraded events | 0 | 0 | 0 |
| Lexical evaluations | 9 | 19 | 13 |
| Lexical `PRELOAD` / `HOLD` / `UNDO` | 4 / 5 / 0 | 0 / 19 / 0 | 0 / 13 / 0 |
| Delivery latency p50 | 14.357 ms | 23.042 ms | 29.507 ms |
| Delivery latency p95 (= max) | 1,180.068 ms | 1,476.780 ms | 695.001 ms |

Partials are 0 by configuration. The semantic lane was not enabled in these replays.

**Reading the latency rows:** delivery latency is the time from the *last audio chunk sent* to the arrival of a final frame. Chunks keep flowing every 50 ms during the replay, so every final that arrives mid-stream shows less than 50 ms whatever the transcription time was. The p95/max is the last segment of each take, delivered after the audio ended. Neither figure is speech-end → final latency, so neither can fill the `D-07` latency rows.

### Lexical preloads (take1)

| Transcribed text | Candidate | Matched phrase (source) |
| --- | --- | --- |
| «Real Time. Hoy vamos a ver el problema en las diepositivas» | `GOTO_NODE` `node_problem` | «el problema» (`node_trigger`) |
| «Estática y cómo funciona el sistema. Primero, quiero mostrar las cifras.» | `GOTO_NODE` `node_arch` | «cómo funciona» (`node_trigger`) |
| «Las principales de la demo. Veamos los números.» | `GOTO_NODE` `node_metrics` | «veamos los números» (`voice_trigger`) |
| «En esta sección revisaremos la arquitectura del flujo del trabajo. Siguiente punto.» | `REVEAL_STEP` `node_intro`, `step_index` 0 | «siguiente punto» (`voice_trigger`) |

### Transcript observations

- **Spanish recognition errors:** «diepositivas» (diapositivas), «copilotas» and «presentaciones entero» in take1; «Router Semático» and «Prodomenio, Router Semantico Usanoma.» in take2; «No vamos a usar en bendis suelte como mombra al fijo de coseno.» in take3.
- **Language drift:** one take1 segment came back in English («Now I want to go back to the previous topic to clarify an idea.») while labeled `es`; it was held with no `UNDO`. «Toma Uno» was labeled `it`.
- **Wrong script:** one take3 segment came back as Urdu-script gibberish, labeled `ur`.
- **Glossary-prompt hallucinations:** «RouterProvider, RouterProvider, HUD» (take1 and take3), «RouterProvider, RouterProvider,» and «RouterProvider.com» (take3).
- **Glossary and polysemy:** take2 `Chad` segments were unreliable («cuando dice Chad, entonces no coloquele en redes el uso de eso está fuera de una...»).
- **Traps:** all 13 take3 segments held. Recognizable trap phrases included «Veamos los números más adelante, no obra.», «No pasemos al siguiente punto todavía, primero quiero explicar esta idea.» and «Para volver atrás en la historia, tendríamos que revisar el proyecto antiguo.». Four other segments were hallucinated or gibberish, so their `HOLD` says nothing about the phrase actually spoken.

## Semantic router probe

### Configuration and method

```bash
ROUTER_PROVIDER=vllm
ROUTER_BASE_URL=https://88qk4gqb80wqw0-8000.proxy.runpod.net/v1
ROUTER_MODEL=qwen2.5-3b-instruct
ROUTER_JSON_MODE=false
```

A one-off script (not committed) called `createCloudRouterProviderFromEnv(process.env)` and `RouterEngine.evaluateSemantic(provider, [utterance], { atMs: 0, role: "mic_presenter" })` with the `examples/manifest.example.json` whitelist. No API key was used. The recorded run set `semanticTimeoutMs: 15000` to observe model decisions; the engine default is 2,500 ms.

### Results

All `PRELOAD` results are `REVEAL_STEP` with confidence 0.85. Active step is 0 in every case, meaning that no step has been revealed and `step_index` 0 is the next pending one.

| Case | Active node | Utterance | Observed `RouterResult` | Latency | Assessment |
| --- | --- | --- | --- | --- | --- |
| `paraphrase_node_metrics` | `node_arch` | «revisemos las cifras de rendimiento y presupuesto de latencia» | `PRELOAD` `node_arch` `step_index` 1 | 2,057.131 ms | Missed: expected a jump to `node_metrics` |
| `negation_trap` | `node_arch` | «hoy no vamos a entrar en métricas de costos» | `HOLD` (`Negated statement about metrics`) | 2,873.839 ms | Correct abstention |
| `ambiguous` | `node_arch` | «tal vez veamos algo después» | `PRELOAD` `node_arch` `step_index` 1 | 1,936.412 ms | Missed abstention: expected `HOLD` |
| `step_reveal_siguiente_punto` | `node_arch` | «siguiente punto» | `PRELOAD` `node_arch` `step_index` 0 | 1,361.650 ms | Next pending step |
| `jump_to_arch_from_intro` | `node_intro` | «pasemos a la arquitectura» | `PRELOAD` `node_intro` `step_index` 1 | 3,753.265 ms | Missed: expected a jump to `node_arch` |
| `off_domain` | `node_arch` | «¿quién ganó el partido de fútbol ayer?» | `HOLD` (`Speech is off-topic and lacks polarity.`) | 1,316.192 ms | Safe abstention |

- **Model quality:** the transport, JSON parsing and whitelist path worked, but the 3B model is unreliable for this task. It proposed a local step reveal in both node-jump cases and in the ambiguous one.
- **Default timeout:** two of the six calls took longer than the 2,500 ms default, which would have turned them into `HOLD` `PROVIDER_TIMEOUT`.
- **Fail-safe observed live:** an earlier attempt with the default timeout, while the endpoint was still warming up, returned `HOLD` `PROVIDER_TIMEOUT` twice (~2,501 ms) and `HOLD` `PROVIDER_ERROR` once (~508 ms), with no public candidate. That attempt is not in the raw JSON.

## Limitations

- One run per take and per router case, with one small model per path; no repetitions, load or concurrency.
- No reference transcripts were scored. Transcript observations are qualitative.
- The replay CLI and probe script drive the providers directly. `/ws/session`, the HUD, a browser and a physical microphone were not part of these runs.
- Only `mic_presenter` was replayed; `take3-qa.wav` and `mic_qa` were not.
- The router was reached with `ROUTER_PROVIDER=vllm` against a keyless Pod proxy URL. `ROUTER_PROVIDER=runpod` shares `OpenAiCompatibleJsonTransport`, but the keyed RunPod queue gateway (`/openai/v1`) was not exercised.
- AssemblyAI, Deepgram, Google Cloud STT V2, Gemini and real-key semantic validation remain **Pending**.

## Cleanup and billing

- Both Pods were terminated after the runs (delete returned 204); read-backs showed 0 Pods and 0 endpoints.
- A scale-to-zero serverless endpoint (`f3lv4zvskz399r`, `runpod-workers/worker-vllm`) was also created and deleted without being invoked: no worker started and no usage was billed. Deleting its template (`5gozfssemq`) returned 400 (`pending cleanup, within about 90 minutes`), although the template list was already empty.
- RunPod prepaid balance went from $8.6216280555 to $8.2605618796: **about $0.36** for the whole validation, including image pulls, model downloads and all runs. This is session spend, not a cost-per-hour metric.

## Raw evidence and related docs

- Whisper replays: [`take1`](./2026-12-29-live-runpod-whisper-take1.json), [`take2`](./2026-12-29-live-runpod-whisper-take2.json), [`take3`](./2026-12-29-live-runpod-whisper-take3.json)
- Router probe: [`2026-12-29-live-runpod-router-probe.json`](./2026-12-29-live-runpod-router-probe.json)
- Provider evaluation and `D-07`: [`docs/11-audio-provider-evaluation.md`](../../../docs/11-audio-provider-evaluation.md)
- Previous local run: [`2026-12-21-engine-e2e-local.md`](./2026-12-21-engine-e2e-local.md)
- AI usage report: [`ai-usage/2026-12-29-live-runpod-validation.md`](../../../ai-usage/2026-12-29-live-runpod-validation.md)
