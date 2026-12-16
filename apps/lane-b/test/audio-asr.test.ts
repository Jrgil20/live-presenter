import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  AudioAsrPipeline,
  DEFAULT_VAD_MAX_SEGMENT_MS,
  DEFAULT_VAD_SILENCE_TIMEOUT_MS,
  DropOldestBuffer,
  PCM_CHANNEL_COUNT,
  PCM_SAMPLE_RATE_HZ,
  PcmFrameAssembler,
  SimulatedAsrProvider,
  VadSegmenter,
  assertMandatoryAudioConstraints,
  buildPresenterAudioConfig,
  buildQaAudioConfig,
  connectCaptureChannelToPipeline,
  createAsrStartOptionsFromManifest,
  createPresenterCaptureChannel,
  createQaCaptureChannel,
  requestAudioCapture,
  samplesForDurationMs
} from "../src/index.js";
import type {
  AudioStreamConfig,
  ListeningEvent,
  Manifest,
  MediaDevicesLike,
  Pcm16Frame,
  SpeechWindow,
  TranscriptUpdateEvent,
  VadOutput
} from "../src/index.js";

function loadExampleManifest(): Manifest {
  const url = new URL("../../../examples/manifest.example.json", import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as Manifest;
}

function constantPcm(sampleCount: number, amplitude: number): Int16Array {
  return new Int16Array(sampleCount).fill(amplitude);
}

function silentPcm(sampleCount: number): Int16Array {
  return new Int16Array(sampleCount);
}

test("SimulatedAsrProvider emits partials then final sharing segment_id with language and active_phrases", async () => {
  const provider = new SimulatedAsrProvider([
    {
      text: "veamos los números",
      language: "es",
      partials: ["veamos los"],
      activePhrases: ["veamos los números"]
    }
  ]);
  const frames: TranscriptUpdateEvent[] = [];
  provider.onTranscript((frame) => frames.push(frame));

  await provider.start(createAsrStartOptionsFromManifest(loadExampleManifest().meta));
  provider.pushAudioChunk(constantPcm(320, 1000));
  provider.pushAudioChunk(constantPcm(320, 1000));
  provider.pushAudioChunk(constantPcm(320, 1000));

  assert.equal(frames.length, 2);
  assert.deepEqual(frames[0], {
    type: "TRANSCRIPT_UPDATE",
    segment_id: "seg_001",
    text: "veamos los",
    is_final: false,
    language: "es",
    active_phrases: ["veamos los números"]
  });
  assert.deepEqual(frames[1], {
    type: "TRANSCRIPT_UPDATE",
    segment_id: "seg_001",
    text: "veamos los números",
    is_final: true,
    language: "es",
    active_phrases: ["veamos los números"]
  });
  assert.equal(frames[0]?.segment_id, frames[1]?.segment_id);
  assert.equal(frames[0]?.is_final, false);
  assert.equal(frames[1]?.is_final, true);
});

test("ASR start options propagate domain_context, glossary_bias and languageHint without forcing es", async () => {
  const manifest = loadExampleManifest();
  const options = createAsrStartOptionsFromManifest(manifest.meta, "auto");
  assert.deepEqual(options, {
    domainContext: manifest.meta.domain_context,
    glossaryBias: manifest.meta.glossary_bias,
    languageHint: "auto"
  });
  assert.notEqual(options.glossaryBias, manifest.meta.glossary_bias);
  assert.equal(options.languageHint === "es", false);

  const provider = new SimulatedAsrProvider(
    [
      { text: "next point please", partials: ["next point"], activePhrases: ["siguiente punto"] },
      { text: "volver atrás", language: "es", partials: ["volver"], activePhrases: ["volver atrás"] }
    ],
    { chunksPerEmission: 1 }
  );
  const frames: TranscriptUpdateEvent[] = [];
  provider.onTranscript((frame) => frames.push(frame));

  await provider.start(options);
  assert.deepEqual(provider.getStartOptions(), options);

  provider.pushAudioChunk(constantPcm(320, 1000));
  provider.pushAudioChunk(constantPcm(320, 1000));
  provider.pushAudioChunk(constantPcm(320, 1000));
  provider.pushAudioChunk(constantPcm(320, 1000));

  assert.deepEqual(
    frames.map((frame) => [frame.segment_id, frame.is_final, frame.language, frame.text]),
    [
      ["seg_001", false, "en", "next point"],
      ["seg_001", true, "en", "next point please"],
      ["seg_002", false, "es", "volver"],
      ["seg_002", true, "es", "volver atrás"]
    ]
  );
  assert.deepEqual(frames[0]?.active_phrases, []);
  assert.deepEqual(frames[3]?.active_phrases, ["volver atrás"]);

  const englishHintProvider = new SimulatedAsrProvider([{ text: "hola a todos", partials: [] }]);
  const hintedFrames: TranscriptUpdateEvent[] = [];
  englishHintProvider.onTranscript((frame) => hintedFrames.push(frame));
  await englishHintProvider.start({
    domainContext: "technical pitch",
    glossaryBias: ["pipeline"],
    languageHint: "en"
  });
  englishHintProvider.pushAudioChunk(constantPcm(320, 1000));
  assert.equal(hintedFrames[0]?.language, "en");
});

test("PcmFrameAssembler reconciles uneven chunks into ordered frames and preserves remainder", () => {
  const assembler = new PcmFrameAssembler(4);
  const frames = [
    ...assembler.push(Int16Array.from([1, 2, 3])),
    ...assembler.push(Int16Array.from([4, 5])),
    ...assembler.push(Int16Array.from([6, 7, 8, 9, 10]))
  ];

  assert.deepEqual(
    frames.map((frame) => Array.from(frame)),
    [
      [1, 2, 3, 4],
      [5, 6, 7, 8]
    ]
  );
  assert.equal(assembler.pendingSamples, 2);
  assert.deepEqual(Array.from(assembler.flush() ?? []), [9, 10]);
  assert.equal(assembler.flush(), undefined);
});

test("capture channels emit role-isolated PCM16 mono 16 kHz frames and chunks reappear after PTT re-press", () => {
  const presenter = createPresenterCaptureChannel();
  const qa = createQaCaptureChannel();
  const presenterFrames: Pcm16Frame[] = [];
  const qaFrames: Pcm16Frame[] = [];
  presenter.onFrame((frame) => presenterFrames.push(frame));
  qa.onFrame((frame) => qaFrames.push(frame));

  const presenterChunk = constantPcm(samplesForDurationMs(20), 1200);
  presenter.pushChunk(presenterChunk);
  assert.equal(presenterFrames.length, 1);
  const presenterFrame = presenterFrames[0];
  assert.ok(presenterFrame);
  assert.equal(presenterFrame.role, "mic_presenter");
  assert.equal(presenterFrame.sequence, 0);
  assert.equal(presenterFrame.sampleRate, PCM_SAMPLE_RATE_HZ);
  assert.equal(presenterFrame.channels, PCM_CHANNEL_COUNT);
  assert.deepEqual(Array.from(presenterFrame.samples), Array.from(presenterChunk));

  qa.pushChunk(constantPcm(samplesForDurationMs(20), 1500));
  assert.equal(qaFrames.length, 0);

  qa.setPushToTalkPressed(true);
  qa.pushChunk(constantPcm(samplesForDurationMs(10), 1500));
  assert.equal(qaFrames.length, 0);

  qa.setPushToTalkPressed(false);
  qa.setPushToTalkPressed(true);
  const firstQaChunk = constantPcm(samplesForDurationMs(20), 1700);
  qa.pushChunk(firstQaChunk);
  assert.equal(qaFrames.length, 1);

  qa.setPushToTalkPressed(false);
  qa.setPushToTalkPressed(true);
  const secondQaChunk = constantPcm(samplesForDurationMs(20), 2100);
  qa.pushChunk(secondQaChunk);
  assert.equal(qaFrames.length, 2);

  const qaFrame = qaFrames[0];
  const reappearedFrame = qaFrames[1];
  assert.ok(qaFrame);
  assert.ok(reappearedFrame);
  assert.equal(qaFrame.role, "mic_qa");
  assert.equal(qaFrame.sequence, 0);
  assert.equal(qaFrame.sampleRate, PCM_SAMPLE_RATE_HZ);
  assert.equal(qaFrame.channels, PCM_CHANNEL_COUNT);
  assert.deepEqual(Array.from(qaFrame.samples), Array.from(firstQaChunk));
  assert.equal(reappearedFrame.role, "mic_qa");
  assert.equal(reappearedFrame.sequence, 1);
  assert.deepEqual(Array.from(reappearedFrame.samples), Array.from(secondQaChunk));
  assert.equal(presenterFrames.length, 1);
});

test("pipeline and capture channel reject cross-role frames (R-AU-01/R-AU-02)", async () => {
  const provider = new SimulatedAsrProvider([]);
  await provider.start({
    domainContext: "technical pitch",
    glossaryBias: [],
    languageHint: "auto"
  });
  const pipeline = new AudioAsrPipeline({ role: "mic_presenter", provider });
  const qa = createQaCaptureChannel();
  assert.throws(() => connectCaptureChannelToPipeline(qa, pipeline), /Cannot connect/);
  assert.throws(
    () =>
      pipeline.pushFrame({
        role: "mic_qa",
        sequence: 0,
        samples: constantPcm(samplesForDurationMs(20), 1000),
        sampleRate: PCM_SAMPLE_RATE_HZ,
        channels: PCM_CHANNEL_COUNT
      }),
    /Role isolation violation/
  );

  const presenter = createPresenterCaptureChannel();
  const disconnect = connectCaptureChannelToPipeline(presenter, pipeline);
  presenter.pushChunk(constantPcm(samplesForDurationMs(20), 1000));
  disconnect();
});

test("VAD emits LISTENING with rms_level and segments on fast silence timeout", () => {
  const segmenter = new VadSegmenter();
  const frameSamples = samplesForDurationMs(20);
  const voicedFrame = constantPcm(frameSamples, 0x4000);
  const silentFrame = silentPcm(frameSamples);

  const firstOutput = segmenter.pushSamples(voicedFrame);
  assert.equal(firstOutput.listeningEvents.length, 1);
  const listening = firstOutput.listeningEvents[0];
  assert.ok(listening);
  assert.equal(listening.type, "LISTENING");
  assert.ok(listening.rms_level > 0.49 && listening.rms_level < 0.51);

  segmenter.pushSamples(voicedFrame);
  segmenter.pushSamples(voicedFrame);

  let output: VadOutput = { listeningEvents: [], windows: [], segments: [] };
  for (let index = 0; index < 11; index += 1) {
    output = segmenter.pushSamples(silentFrame);
  }
  assert.equal(output.segments.length, 0);

  output = segmenter.pushSamples(silentFrame);
  assert.equal(output.segments.length, 1);
  const segment = output.segments[0];
  assert.ok(segment);
  assert.equal(segment.samples.length, 3 * frameSamples);
  assert.equal(segment.windows.length, 1);
  assert.equal(segment.windows[0]?.samples.length, 3 * frameSamples);
  assert.ok(DEFAULT_VAD_SILENCE_TIMEOUT_MS < 800);
  assert.ok(DEFAULT_VAD_MAX_SEGMENT_MS < 20_000);

  const resumed = segmenter.pushSamples(voicedFrame);
  assert.equal(resumed.listeningEvents.length, 1);
  assert.equal(resumed.segments.length, 0);
  const flushed = segmenter.flush();
  assert.equal(flushed.segments.length, 1);
  assert.equal(flushed.segments[0]?.samples.length, frameSamples);
});

test("VAD emits short overlapping windows while speaking and does not duplicate the tail", () => {
  const segmenter = new VadSegmenter({
    frameMs: 20,
    windowMs: 100,
    overlapMs: 50,
    silenceTimeoutMs: 100,
    maxSegmentMs: 4_000
  });
  const frameSamples = samplesForDurationMs(20);
  const windowSamples = samplesForDurationMs(100);
  const hopSamples = samplesForDurationMs(50);
  const voicedFrame = constantPcm(frameSamples, 0x4000);
  const windows: SpeechWindow[] = [];

  for (let index = 0; index < 10; index += 1) {
    const output = segmenter.pushSamples(voicedFrame);
    windows.push(...output.windows);
  }

  assert.equal(windows.length, 3);
  assert.deepEqual(
    windows.map((window) => [window.startSample, window.endSample]),
    [
      [0, windowSamples],
      [hopSamples, hopSamples + windowSamples],
      [hopSamples * 2, hopSamples * 2 + windowSamples]
    ]
  );
  for (const window of windows) {
    assert.equal(window.samples.length, windowSamples);
    assert.equal(window.sampleRate, PCM_SAMPLE_RATE_HZ);
    assert.equal(window.channels, PCM_CHANNEL_COUNT);
  }
  assert.equal(
    (windows[1]?.startSample ?? 0) < (windows[0]?.endSample ?? 0),
    true
  );

  let silenceOutput = segmenter.pushSamples(silentPcm(frameSamples));
  for (let index = 0; index < 4; index += 1) {
    silenceOutput = segmenter.pushSamples(silentPcm(frameSamples));
  }
  assert.equal(silenceOutput.segments.length, 1);
  assert.equal(silenceOutput.segments[0]?.windows.length, 3);
});

test("VAD cuts continuous speech at bounded maxSegmentMs and rejects legacy chunk settings", () => {
  const segmenter = new VadSegmenter({
    frameMs: 20,
    windowMs: 40,
    overlapMs: 20,
    silenceTimeoutMs: 100,
    maxSegmentMs: 100
  });
  const voicedFrame = constantPcm(samplesForDurationMs(20), 0x4000);
  const segments = [] as Array<{ samples: Int16Array; windows: readonly SpeechWindow[] }>;
  for (let index = 0; index < 8; index += 1) {
    segments.push(...segmenter.pushSamples(voicedFrame).segments);
  }
  const flushed = segmenter.flush();
  segments.push(...flushed.segments);

  assert.deepEqual(
    segments.map((segment) => segment.samples.length),
    [samplesForDurationMs(100), samplesForDurationMs(60)]
  );
  assert.throws(() => new VadSegmenter({ maxSegmentMs: 20_000 }), /20000 ms/);
  assert.throws(() => new VadSegmenter({ silenceTimeoutMs: 800 }), /800 ms/);
});

test("DropOldestBuffer is bounded and drops oldest entries without blocking", () => {
  const buffer = new DropOldestBuffer<number>(3);
  assert.equal(buffer.push(1), 0);
  assert.equal(buffer.push(2), 0);
  assert.equal(buffer.push(3), 0);
  assert.equal(buffer.push(4), 1);
  assert.equal(buffer.push(5), 1);
  assert.equal(buffer.size, 3);
  assert.equal(buffer.droppedCount, 2);
  assert.deepEqual(buffer.drain(), [3, 4, 5]);
  assert.deepEqual(buffer.drain(), []);
  assert.equal(buffer.push(6), 0);
  assert.equal(buffer.size, 1);
  assert.throws(() => new DropOldestBuffer<number>(0), RangeError);
});

test("AudioAsrPipeline emits LISTENING, drops oldest queued windows and feeds ASR in order", async () => {
  const provider = new SimulatedAsrProvider([
    {
      text: "veamos los números",
      language: "es",
      partials: ["veamos los"],
      activePhrases: ["veamos los números"]
    }
  ]);
  const frames: TranscriptUpdateEvent[] = [];
  provider.onTranscript((frame) => frames.push(frame));
  await provider.start(createAsrStartOptionsFromManifest(loadExampleManifest().meta));

  const listening: ListeningEvent[] = [];
  const pipeline = new AudioAsrPipeline({
    role: "mic_presenter",
    provider,
    queueCapacity: 2,
    onListening: (event) => listening.push(event),
    vad: {
      frameMs: 20,
      windowMs: 40,
      overlapMs: 20,
      silenceTimeoutMs: 40,
      maxSegmentMs: 1_000
    }
  });

  const voicedFrame = constantPcm(samplesForDurationMs(20), 0x4000);
  for (let index = 0; index < 5; index += 1) {
    pipeline.pushSamples(voicedFrame);
  }

  assert.equal(listening.length, 5);
  assert.equal(listening[0]?.type, "LISTENING");
  assert.ok((listening[0]?.rms_level ?? 0) > 0.49);
  assert.equal(pipeline.queuedWindows, 2);
  assert.equal(pipeline.droppedWindows, 2);
  assert.equal(frames.length, 0);

  assert.equal(pipeline.drainToProvider(), 2);
  assert.equal(frames.length, 2);
  assert.equal(frames[0]?.segment_id, frames[1]?.segment_id);
  assert.equal(frames[0]?.is_final, false);
  assert.equal(frames[1]?.is_final, true);
  assert.equal(pipeline.queuedWindows, 0);
});

test("audio capture constraints are mandatory for both roles and always requested (R-AU-04)", async () => {
  assert.deepEqual(buildPresenterAudioConfig(), {
    role: "mic_presenter",
    constraints: { echoCancellation: true, noiseSuppression: true }
  });
  assert.deepEqual(buildQaAudioConfig(), {
    role: "mic_qa",
    constraints: { echoCancellation: true, noiseSuppression: true }
  });
  assert.throws(
    () => assertMandatoryAudioConstraints({ echoCancellation: false, noiseSuppression: true }),
    /echoCancellation/
  );
  assert.throws(
    () => assertMandatoryAudioConstraints({ echoCancellation: true, noiseSuppression: false }),
    /noiseSuppression/
  );

  let requested: MediaStreamConstraints | undefined;
  const fakeDevices: MediaDevicesLike = {
    async getUserMedia(constraints) {
      requested = constraints;
      return {} as MediaStream;
    }
  };
  await requestAudioCapture(buildQaAudioConfig(), fakeDevices);
  assert.deepEqual(requested, {
    audio: { echoCancellation: true, noiseSuppression: true }
  });

  let called = 0;
  const invalidConfig = {
    role: "mic_qa",
    constraints: { echoCancellation: false, noiseSuppression: true }
  } as unknown as AudioStreamConfig;
  await assert.rejects(
    () =>
      requestAudioCapture(invalidConfig, {
        async getUserMedia() {
          called += 1;
          return {} as MediaStream;
        }
      }),
    /echoCancellation/
  );
  assert.equal(called, 0);
});
