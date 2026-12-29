import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  AssemblyAiAsrProvider,
  AudioAsrPipeline,
  DeepgramAsrProvider,
  HttpWhisperWindowTranscriber,
  LocalWhisperAsrProvider,
  OpenAiWhisperTranscriber,
  SimulatedAsrProvider,
  VadSegmenter,
  createAsrProviderFromEnv,
  createCloudRouterProviderFromEnv,
  createLaneBWsServer,
  createNodeAsrSocketFactory,
  decodeWavPcm16Mono,
  extractJsonPayload,
  pcm16ToBytes,
  samplesForDurationMs,
  type AsrProvider,
  type AsrSocket,
  type FetchLike,
  type ListeningEvent,
  type Manifest,
  type QaRouteResult,
  type TranscriptUpdateEvent,
  type WhisperWindowRequest,
  type WhisperWindowTranscriber,
  type WsEvent
} from "../src/index.js";

function loadExampleManifest(): Manifest {
  const url = new URL("../../../examples/manifest.example.json", import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as Manifest;
}

function constantPcm(durationMs: number, amplitude: number): Int16Array {
  return new Int16Array(samplesForDurationMs(durationMs)).fill(amplitude);
}

function silentPcm(durationMs: number): Int16Array {
  return new Int16Array(samplesForDurationMs(durationMs));
}

function concatPcm(...chunks: readonly Int16Array[]): Int16Array {
  let total = 0;
  for (const chunk of chunks) {
    total += chunk.length;
  }
  const out = new Int16Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(
  condition: () => boolean,
  description: string,
  timeoutMs = 2_000
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (condition()) {
      return;
    }
    await sleep(5);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

test("AudioAsrPipeline uses raw-pcm forwarding for streaming/Whisper providers while still emitting LISTENING", () => {
  const receivedChunks: Int16Array[] = [];
  const rawProvider: AsrProvider = {
    audioInputMode: "raw-pcm",
    async start() {},
    async stop() {},
    pushAudioChunk(chunk) {
      receivedChunks.push(chunk);
    },
    onTranscript: () => () => {},
    onStatus: () => () => {}
  };

  const listening: ListeningEvent[] = [];
  const pipeline = new AudioAsrPipeline({
    role: "mic_presenter",
    provider: rawProvider,
    onListening: (event) => listening.push(event)
  });

  assert.equal(pipeline.forwardingMode, "raw-pcm");

  const c1 = constantPcm(40, 0x3000);
  const c2 = silentPcm(40);
  const c3 = constantPcm(40, 0x2000);
  pipeline.pushSamples(c1);
  pipeline.pushSamples(c2);
  pipeline.pushSamples(c3);

  assert.equal(listening.length, 4); // 2 x 20ms in c1 + 2 x 20ms in c3
  assert.equal(pipeline.queuedWindows, 3);
  assert.equal(pipeline.drainToProvider(), 3);
  assert.equal(receivedChunks.length, 3);
  // Exact gapless, non-overlapping PCM preserved including intermediate silence.
  assert.deepEqual(Array.from(receivedChunks[0] ?? []), Array.from(c1));
  assert.deepEqual(Array.from(receivedChunks[1] ?? []), Array.from(c2));
  assert.deepEqual(Array.from(receivedChunks[2] ?? []), Array.from(c3));

  // Verify default audioInputMode declarations on built-in providers.
  assert.equal(new SimulatedAsrProvider([]).audioInputMode, "vad-windows");
  assert.equal(
    new AssemblyAiAsrProvider({ apiKey: "k" }).audioInputMode,
    "raw-pcm"
  );
  assert.equal(
    new DeepgramAsrProvider({ apiKey: "k" }).audioInputMode,
    "raw-pcm"
  );
  assert.equal(
    new LocalWhisperAsrProvider({
      transcriber: { async transcribeWindow() { return { text: "" }; } }
    }).audioInputMode,
    "raw-pcm"
  );
});

test("VadSegmenter preRollFrames and preserveIntraSpeechSilence protect onset and mid-word consonants without appending trailing silence", () => {
  const segmenter = new VadSegmenter({
    frameMs: 20,
    windowMs: 120,
    overlapMs: 60,
    silenceTimeoutMs: 120,
    maxSegmentMs: 2_000,
    preRollFrames: 2,
    preserveIntraSpeechSilence: true
  });

  const pre1 = silentPcm(20);
  pre1[0] = 1; // below RMS threshold, tagged to verify pre-roll retention
  const pre2 = silentPcm(20);
  pre2[0] = 2;
  const voiced1 = constantPcm(40, 0x3000);
  const gap = silentPcm(40); // 40 ms < 120 ms silenceTimeoutMs (e.g. 'p' closure in "punto")
  gap[0] = 7;
  const voiced2 = constantPcm(40, 0x3000);
  const trailSilence = silentPcm(120); // >= 120 ms triggers segment finalization

  segmenter.pushSamples(pre1);
  segmenter.pushSamples(pre2);
  assert.equal(segmenter.isInSpeech, false);

  segmenter.pushSamples(voiced1);
  assert.equal(segmenter.isInSpeech, true);
  segmenter.pushSamples(gap);
  segmenter.pushSamples(voiced2);
  const finalized = segmenter.pushSamples(trailSilence);

  assert.equal(segmenter.isInSpeech, false);
  assert.equal(finalized.segments.length, 1);
  const seg = finalized.segments[0];
  assert.ok(seg);
  // Total = 40ms pre-roll + 40ms voiced1 + 40ms bridged gap + 40ms voiced2 = 160ms (trailing 120ms trimmed).
  assert.equal(seg.samples.length, samplesForDurationMs(160));
  assert.equal(seg.samples[0], 1);
  assert.equal(seg.samples[samplesForDurationMs(20)], 2);
  assert.equal(seg.samples[samplesForDurationMs(80)], 7);
});

test("LocalWhisperAsrProvider sends full utterance on finalization, handles exact window boundary, emitPartials=false, and idleFlushMs", async () => {
  const requests: WhisperWindowRequest[] = [];
  const transcriber: WhisperWindowTranscriber = {
    async transcribeWindow(req) {
      requests.push(req);
      return { text: "siguiente punto", language: "es" };
    }
  };

  // 1) Exact window-boundary finalization with emitPartials=false:
  //    200 ms voiced == windowMs (100) + 2*hop (50) -> ends right on a window boundary.
  const provider = new LocalWhisperAsrProvider({
    transcriber,
    emitPartials: false,
    vad: {
      frameMs: 20,
      windowMs: 100,
      overlapMs: 50,
      silenceTimeoutMs: 100,
      maxSegmentMs: 2_000,
      preRollFrames: 0,
      preserveIntraSpeechSilence: true
    }
  });
  const frames: TranscriptUpdateEvent[] = [];
  provider.onTranscript((frame) => frames.push(frame));
  await provider.start({
    domainContext: "Live Presenter",
    glossaryBias: ["pipeline"],
    languageHint: "auto"
  });

  provider.pushAudioChunk(constantPcm(200, 0x3000));
  provider.pushAudioChunk(silentPcm(100));
  await waitFor(() => frames.length === 1, "final frame on exact window boundary");

  assert.equal(requests.length, 1);
  assert.equal(requests[0]?.isSegmentFinal, true);
  // Full 200 ms utterance sent, NOT just the 100 ms tail window!
  assert.equal(requests[0]?.samples.length, samplesForDurationMs(200));
  assert.equal(frames[0]?.is_final, true);
  assert.equal(frames[0]?.segment_id, "whisper_001");
  await provider.stop();

  // 2) idleFlushMs auto-flushes when audio stops arriving without trailing silence.
  const idleRequests: WhisperWindowRequest[] = [];
  const idleFrames: TranscriptUpdateEvent[] = [];
  const idleProvider = new LocalWhisperAsrProvider({
    transcriber: {
      async transcribeWindow(req) {
        idleRequests.push(req);
        return { text: "veamos los números", language: "es" };
      }
    },
    emitPartials: false,
    idleFlushMs: 40,
    vad: {
      frameMs: 20,
      windowMs: 200,
      overlapMs: 100,
      silenceTimeoutMs: 200,
      maxSegmentMs: 2_000,
      preRollFrames: 0
    }
  });
  idleProvider.onTranscript((frame) => idleFrames.push(frame));
  await idleProvider.start({
    domainContext: "Live Presenter",
    glossaryBias: [],
    languageHint: "auto"
  });

  idleProvider.pushAudioChunk(constantPcm(100, 0x3000));
  await waitFor(() => idleFrames.length === 1, "idleFlushMs auto-finalization");
  assert.equal(idleRequests.length, 1);
  assert.equal(idleRequests[0]?.isSegmentFinal, true);
  assert.equal(idleFrames[0]?.text, "veamos los números");
  await idleProvider.stop();
});

test("OpenAiWhisperTranscriber encodes multipart WAV, omits language on auto, and supports keyless custom RunPod endpoints", async () => {
  let capturedUrl = "";
  let capturedHeaders: Record<string, string> = {};
  let capturedBodyBytes: Uint8Array | undefined;

  const transcriber = new OpenAiWhisperTranscriber({
    baseUrl: "https://pod-whisper.proxy.runpod.net/v1/",
    model: "Systran/faster-whisper-large-v3",
    fetchFn: async (input, init) => {
      capturedUrl = String(input);
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      capturedBodyBytes = init?.body as unknown as Uint8Array;
      return {
        ok: true,
        status: 200,
        async json() {
          return { text: "veamos los números", language: "es" };
        }
      };
    }
  });

  const samples = constantPcm(40, 1_234);
  const res = await transcriber.transcribeWindow({
    samples,
    sampleRate: 16_000,
    initialPrompt: "Live Presenter\nGlossary: pipeline, cold-start",
    languageHint: "auto",
    isSegmentFinal: true
  });

  assert.deepEqual(res, { text: "veamos los números", language: "es" });
  assert.equal(capturedUrl, "https://pod-whisper.proxy.runpod.net/v1/audio/transcriptions");
  assert.equal(capturedHeaders.authorization, undefined);
  assert.match(capturedHeaders["content-type"] ?? "", /^multipart\/form-data; boundary=/);
  assert.ok(capturedBodyBytes instanceof Uint8Array);

  const bodyText = new TextDecoder("latin1").decode(capturedBodyBytes);
  assert.match(bodyText, /name="model"\r\n\r\nSystran\/faster-whisper-large-v3\r\n/);
  assert.match(bodyText, /name="response_format"\r\n\r\nverbose_json\r\n/);
  assert.match(bodyText, /name="prompt"\r\n\r\nLive Presenter\nGlossary: pipeline, cold-start\r\n/);
  assert.equal(bodyText.includes('name="language"'), false);

  // Extract embedded WAV payload and decode it to verify lossless PCM16 round-trip.
  const riffIndex = bodyText.indexOf("RIFF");
  assert.ok(riffIndex >= 0);
  const wavLength = 44 + samples.length * 2;
  const decoded = decodeWavPcm16Mono(capturedBodyBytes.subarray(riffIndex, riffIndex + wavLength));
  assert.deepEqual(Array.from(decoded.samples), Array.from(samples));

  // Default OpenAI endpoint requires an API key.
  assert.throws(() => new OpenAiWhisperTranscriber({}), /apiKey is required/);

  // Explicit languageHint="es" and apiKey attach language field and Bearer header.
  let esBody = "";
  let esAuth = "";
  const esTranscriber = new OpenAiWhisperTranscriber({
    baseUrl: "https://api.runpod.ai/v2/abc/openai/v1",
    apiKey: "rp_test_key",
    fetchFn: async (_input, init) => {
      esAuth = ((init?.headers ?? {}) as Record<string, string>).authorization ?? "";
      esBody = new TextDecoder("latin1").decode(init?.body as unknown as Uint8Array);
      return {
        ok: true,
        status: 200,
        async json() {
          return { text: "hola" };
        }
      };
    }
  });
  await esTranscriber.transcribeWindow({
    samples: constantPcm(20, 500),
    sampleRate: 16_000,
    initialPrompt: "",
    languageHint: "es",
    isSegmentFinal: true
  });
  assert.equal(esAuth, "Bearer rp_test_key");
  assert.match(esBody, /name="language"\r\n\r\nes\r\n/);
});

test("HttpWhisperWindowTranscriber sends pcm_b64 alias and Bearer apiKey when configured", async () => {
  let capturedAuth = "";
  let capturedBody: Record<string, unknown> = {};
  const transcriber = new HttpWhisperWindowTranscriber({
    endpointUrl: "http://127.0.0.1:8790/transcribe",
    apiKey: "rp_worker_secret",
    timeoutMs: 5_000,
    fetchFn: async (_input, init) => {
      capturedAuth = ((init?.headers ?? {}) as Record<string, string>).authorization ?? "";
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return {
        ok: true,
        status: 200,
        async json() {
          return { text: "ok", language: "es" };
        }
      };
    }
  });
  await transcriber.transcribeWindow({
    samples: Int16Array.from([10, -10]),
    sampleRate: 16_000,
    initialPrompt: "Pitch",
    languageHint: "auto",
    isSegmentFinal: true
  });
  assert.equal(capturedAuth, "Bearer rp_worker_secret");
  assert.equal(capturedBody.pcm16Base64, capturedBody.pcm_b64);
});

test("createAsrProviderFromEnv and createCloudRouterProviderFromEnv support RunPod, vLLM, Whisper, scripted, and <think> stripping", async () => {
  assert.deepEqual(
    extractJsonPayload('<think>analyzing context...</think>\n{"decision":"HOLD","reason":"NO_SHIFT"}'),
    { decision: "HOLD", reason: "NO_SHIFT" }
  );
  assert.deepEqual(
    extractJsonPayload('Here is the decision:\n{"decision":"UNKNOWN"}'),
    { decision: "UNKNOWN" }
  );

  // ASR env factory checks
  assert.equal(createAsrProviderFromEnv({ env: {} }).label, "simulated");
  assert.equal(createAsrProviderFromEnv({ env: { ASR_PROVIDER: "scripted" } }).label, "scripted");
  assert.equal(
    createAsrProviderFromEnv({ env: { ASR_PROVIDER: "whisper" } }).provider.audioInputMode,
    "raw-pcm"
  );
  assert.equal(
    createAsrProviderFromEnv({
      env: {
        ASR_PROVIDER: "runpod-whisper",
        WHISPER_BASE_URL: "https://pod.proxy.runpod.net/v1",
        WHISPER_MODEL: "whisper-large-v3-turbo"
      }
    }).label,
    "runpod-whisper:whisper-large-v3-turbo"
  );
  assert.throws(
    () => createAsrProviderFromEnv({ env: { ASR_PROVIDER: "nope" } }),
    /Unsupported ASR_PROVIDER/
  );

  // Semantic router env factory for RunPod/vLLM (keyless custom base URL + ROUTER_JSON_MODE=false)
  assert.throws(
    () => createCloudRouterProviderFromEnv({ ROUTER_PROVIDER: "runpod" }),
    /ROUTER_BASE_URL is required/
  );

  let capturedUrl = "";
  let capturedHeaders: Record<string, string> = {};
  let capturedBody: Record<string, unknown> = {};
  const fakeFetch: FetchLike = async (input, init) => {
    capturedUrl = String(input);
    capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
    capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          choices: [
            {
              message: {
                content:
                  '<think>user asked for numbers</think>\n{"decision":"ADVANCE_NODE","target_id":"node_metrics","confidence":0.91}'
              }
            }
          ]
        };
      },
      async text() {
        return "";
      }
    };
  };

  const runpodRouter = createCloudRouterProviderFromEnv(
    {
      ROUTER_PROVIDER: "runpod",
      ROUTER_BASE_URL: "https://pod-vllm.proxy.runpod.net/v1",
      ROUTER_MODEL: "Qwen/Qwen3-8B",
      ROUTER_JSON_MODE: "false"
    },
    fakeFetch
  );
  assert.ok(runpodRouter);
  const manifest = loadExampleManifest();
  const decision = await runpodRouter.decide({
    activeNodeId: "node_intro",
    activeStepIndex: 0,
    domainContext: manifest.meta.domain_context,
    glossaryBias: manifest.meta.glossary_bias,
    transcriptWindow: [{ sentence: "mostremos las cifras", weight: 1.0 }],
    nodes: manifest.nodes.map((n) => ({
      topic_id: n.topic_id,
      title: n.title,
      trigger_phrases: n.trigger_phrases,
      steps: n.steps.map((s) => ({ step_id: s.step_id, title: s.title, trigger_phrases: s.trigger_phrases }))
    }))
  });

  assert.equal(capturedUrl, "https://pod-vllm.proxy.runpod.net/v1/chat/completions");
  assert.equal(capturedHeaders.authorization, undefined);
  assert.equal(capturedBody.model, "Qwen/Qwen3-8B");
  assert.equal("response_format" in capturedBody, false);
  assert.deepEqual(decision, {
    decision: "ADVANCE_NODE",
    target_id: "node_metrics",
    confidence: 0.91
  });
});

test("/ws/session forwards raw PCM to LocalWhisperAsrProvider without double-VAD and flushes on disconnect", async () => {
  const manifest = loadExampleManifest();
  const transcriptions = ["veamos los números", "siguiente punto"];
  let callIndex = 0;

  const whisperProvider = new LocalWhisperAsrProvider({
    transcriber: {
      async transcribeWindow() {
        const text = transcriptions[callIndex] ?? "";
        callIndex += 1;
        return { text, language: "es" };
      }
    },
    emitPartials: false,
    vad: {
      frameMs: 20,
      windowMs: 120,
      overlapMs: 60,
      silenceTimeoutMs: 120,
      maxSegmentMs: 2_000,
      preRollFrames: 1,
      preserveIntraSpeechSilence: true
    }
  });
  await whisperProvider.start({
    domainContext: manifest.meta.domain_context,
    glossaryBias: manifest.meta.glossary_bias,
    languageHint: "auto"
  });

  const qaResults: QaRouteResult[] = [];
  const qaProvider = new SimulatedAsrProvider([
    { text: "¿Cuál es la latencia real?", language: "es", partials: [] }
  ]);
  await qaProvider.start({
    domainContext: manifest.meta.domain_context,
    glossaryBias: manifest.meta.glossary_bias,
    languageHint: "auto"
  });

  let now = 2_000_000;
  const server = await createLaneBWsServer({
    manifest,
    presenterAsrProvider: whisperProvider,
    qaAsrProvider: qaProvider,
    onQaRouteResult: (result) => qaResults.push(result),
    now: () => now
  });

  let observer: AsrSocket | undefined;
  let audioClient: AsrSocket | undefined;
  let qaClient: AsrSocket | undefined;
  try {
    const received: WsEvent[] = [];
    observer = createNodeAsrSocketFactory()(`${server.wsBaseUrl}/ws/session`, {
      headers: { Origin: "http://localhost:5173" }
    });
    observer.addEventListener("message", (raw) => {
      const data = (raw as { readonly data?: unknown }).data;
      if (typeof data === "string") {
        received.push(JSON.parse(data) as WsEvent);
      }
    });
    await new Promise<void>((resolve) => observer?.addEventListener("open", () => resolve()));

    observer.send(
      JSON.stringify({
        type: "ACTIVE_STATE_SYNC",
        state_version: 1,
        active_node_id: "node_intro",
        active_step_index: 1,
        pinned: false
      })
    );
    await waitFor(() => server.engine.getState().activeNodeId === "node_intro", "initial sync");

    // Utterance 1: voiced + trailing silence over /ws/session -> LocalWhisperAsrProvider sees silence cleanly (no double-VAD!).
    audioClient = createNodeAsrSocketFactory()(`${server.wsBaseUrl}/ws/session`, {
      headers: { Origin: "http://localhost:5173" }
    });
    await new Promise<void>((resolve) => audioClient?.addEventListener("open", () => resolve()));
    audioClient.send(pcm16ToBytes(concatPcm(constantPcm(160, 0x3000), silentPcm(160))));

    await waitFor(
      () =>
        received.some(
          (ev) => ev.type === "ANTICIPATING" && ev.candidate_node_id === "node_metrics"
        ),
      "ANTICIPATING node_metrics from LocalWhisperAsrProvider"
    );

    // Move active node to node_metrics so utterance 2 can propose step 1.
    observer.send(
      JSON.stringify({
        type: "ACTIVE_STATE_SYNC",
        state_version: 2,
        active_node_id: "node_metrics",
        active_step_index: 1,
        pinned: false
      })
    );
    await waitFor(() => server.engine.getState().activeNodeId === "node_metrics", "metrics sync");
    now += 2_000;

    // Utterance 2: voiced WITHOUT trailing silence, followed by audio socket close -> server flushes provider!
    audioClient.send(pcm16ToBytes(constantPcm(160, 0x3000)));
    audioClient.close();

    await waitFor(
      () =>
        received.some(
          (ev) =>
            ev.type === "ANTICIPATING" &&
            ev.candidate_node_id === "node_metrics" &&
            ev.candidate_step_index === 1
        ),
      "ANTICIPATING candidate_step_index=1 after audio disconnect flush"
    );

    // Isolated mic_qa routes to qaRouter callback & enriches transcript without broadcasting ANTICIPATING/SHOW_QA_CARD.
    const beforeQa = received.length;
    qaClient = createNodeAsrSocketFactory()(`${server.wsBaseUrl}/ws/session?role=mic_qa`, {
      headers: { Origin: "http://localhost:5173" }
    });
    await new Promise<void>((resolve) => qaClient?.addEventListener("open", () => resolve()));
    qaClient.send(pcm16ToBytes(constantPcm(340, 0x3000)));

    await waitFor(() => qaResults.length === 1, "mic_qa route result");
    assert.equal(qaResults[0]?.kind, "PRELOAD_QA");
    const qaEvents = received.slice(beforeQa);
    assert.equal(
      qaEvents.some((ev) => ev.type === "ANTICIPATING" || ev.type === "SHOW_QA_CARD"),
      false
    );
  } finally {
    qaClient?.close();
    audioClient?.close();
    observer?.close();
    await server.close();
    await whisperProvider.stop();
    await qaProvider.stop();
  }
});
