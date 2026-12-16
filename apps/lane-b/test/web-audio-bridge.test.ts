import assert from "node:assert/strict";
import { test } from "node:test";

import {
  AudioAsrPipeline,
  PCM_CHANNEL_COUNT,
  PCM_SAMPLE_RATE_HZ,
  SimulatedAsrProvider,
  StatefulLinearResampler,
  connectCaptureChannelToPipeline,
  createBrowserWebAudioTapFactory,
  createDualRoleMediaCapture,
  downmixToMono
} from "../src/index.js";
import type {
  BrowserAudioContextLike,
  BrowserAudioNodeLike,
  BrowserGainNodeLike,
  BrowserProcessorNodeLike,
  FloatPcmChunkHandler,
  MediaDevicesLike,
  MediaStreamLike,
  Pcm16Frame,
  WebAudioTapFactory
} from "../src/index.js";

class FakeMediaStream implements MediaStreamLike {
  stoppedTracks = 0;
  readonly id: string;

  constructor(id: string) {
    this.id = id;
  }

  getTracks() {
    return [
      {
        kind: "audio",
        stop: () => {
          this.stoppedTracks += 1;
        }
      }
    ];
  }
}

test("downmixToMono and StatefulLinearResampler convert 48 kHz stereo and 44.1 kHz mono to 16 kHz mono", () => {
  const mono = downmixToMono([Float32Array.from([0.2, 0.4]), Float32Array.from([0.6, 0.8])]);
  assert.ok(Math.abs((mono[0] ?? 0) - 0.4) < 1e-6);
  assert.ok(Math.abs((mono[1] ?? 0) - 0.6) < 1e-6);

  // 48 kHz -> 16 kHz (3:1): 960 samples (20 ms) -> 320 samples (20 ms).
  const resampler48 = new StatefulLinearResampler(48_000, 16_000);
  const out48 = resampler48.process(new Float32Array(960).fill(0.5));
  assert.equal(out48.length, 320);
  assert.ok(Math.abs((out48[0] ?? 0) - 0.5) < 1e-6);

  // 44.1 kHz -> 16 kHz across two chunks yields ~160 samples for 10 ms.
  const resampler44 = new StatefulLinearResampler(44_100, 16_000);
  const part1 = resampler44.process(new Float32Array(220).fill(0.25));
  const part2 = resampler44.process(new Float32Array(221).fill(0.25));
  assert.equal(part1.length + part2.length, 160);
});

test("createDualRoleMediaCapture enforces mandatory constraints, isolates mic_presenter/mic_qa PTT and resamples to 16 kHz", async () => {
  const requestedConstraints: MediaStreamConstraints[] = [];
  const streams: FakeMediaStream[] = [];
  const handlers = new Map<string, FloatPcmChunkHandler>();
  let closedTaps = 0;

  const mediaDevices: MediaDevicesLike = {
    async getUserMedia(constraints) {
      requestedConstraints.push(constraints);
      const stream = new FakeMediaStream(`stream_${streams.length}`);
      streams.push(stream);
      return stream as unknown as MediaStream;
    }
  };

  const tapFactory: WebAudioTapFactory = (stream, onAudioChunk) => {
    const id = (stream as FakeMediaStream).id;
    handlers.set(id, onAudioChunk);
    return {
      close() {
        closedTaps += 1;
      }
    };
  };

  const session = await createDualRoleMediaCapture({
    mediaDevices,
    tapFactory,
    presenterConstraints: { deviceId: "presenter-mic" },
    enableQaMic: true,
    qaConstraints: { deviceId: "qa-mic" }
  });

  assert.equal(session.qaMode, "push_to_talk");
  assert.equal(session.qaMicActive, true);
  assert.deepEqual(requestedConstraints, [
    { audio: { deviceId: "presenter-mic", echoCancellation: true, noiseSuppression: true } },
    { audio: { deviceId: "qa-mic", echoCancellation: true, noiseSuppression: true } }
  ]);

  const presenterFrames: Pcm16Frame[] = [];
  const qaFrames: Pcm16Frame[] = [];
  session.presenterChannel.onFrame((frame) => presenterFrames.push(frame));
  session.qaChannel.onFrame((frame) => qaFrames.push(frame));

  // Connect presenter channel to AudioAsrPipeline to verify end-to-end 16 kHz compatibility.
  const asr = new SimulatedAsrProvider([]);
  await asr.start({ domainContext: "Pitch", glossaryBias: [], languageHint: "auto" });
  const pipeline = new AudioAsrPipeline({ role: "mic_presenter", provider: asr });
  const disconnect = connectCaptureChannelToPipeline(session.presenterChannel, pipeline);

  // Feed 20 ms of 48 kHz stereo audio to presenter -> produces one 20 ms 16 kHz mono frame.
  const presenterTap = handlers.get("stream_0");
  assert.ok(presenterTap);
  presenterTap([new Float32Array(960).fill(0.5), new Float32Array(960).fill(0.5)], 48_000);
  assert.equal(presenterFrames.length, 1);
  assert.equal(presenterFrames[0]?.role, "mic_presenter");
  assert.equal(presenterFrames[0]?.sampleRate, PCM_SAMPLE_RATE_HZ);
  assert.equal(presenterFrames[0]?.channels, PCM_CHANNEL_COUNT);
  assert.equal(presenterFrames[0]?.samples.length, 320);
  assert.equal(qaFrames.length, 0);

  // Feed 20 ms to mic_qa while PTT is NOT pressed -> dropped.
  const qaTap = handlers.get("stream_1");
  assert.ok(qaTap);
  qaTap([new Float32Array(320).fill(0.4)], 16_000);
  assert.equal(qaFrames.length, 0);

  // Press PTT -> mic_qa frame emitted only on qaChannel.
  session.setPushToTalkPressed(true);
  qaTap([new Float32Array(320).fill(0.4)], 16_000);
  assert.equal(qaFrames.length, 1);
  assert.equal(qaFrames[0]?.role, "mic_qa");
  assert.equal(presenterFrames.length, 1);

  disconnect();
  await session.stop();
  assert.equal(closedTaps, 2);
  assert.equal(streams[0]?.stoppedTracks, 1);
  assert.equal(streams[1]?.stoppedTracks, 1);
});

test("createDualRoleMediaCapture falls back to manual_hud_only when mic_qa is omitted or fails (R-AU-03, R-AU-07)", async () => {
  const tapFactory: WebAudioTapFactory = () => ({ close() {} });

  // Omitted mic_qa -> manual HUD only.
  const presenterOnly = await createDualRoleMediaCapture({
    mediaDevices: {
      async getUserMedia() {
        return new FakeMediaStream("p0") as unknown as MediaStream;
      }
    },
    tapFactory
  });
  assert.equal(presenterOnly.qaMode, "manual_hud_only");
  assert.equal(presenterOnly.qaMicActive, false);
  await presenterOnly.stop();

  // Failing mic_qa getUserMedia -> presenter still works, Q&A falls back to manual HUD.
  let calls = 0;
  const degradedQa = await createDualRoleMediaCapture({
    mediaDevices: {
      async getUserMedia() {
        calls += 1;
        if (calls === 2) {
          throw new Error("NotFoundError: second microphone unavailable");
        }
        return new FakeMediaStream("p1") as unknown as MediaStream;
      }
    },
    tapFactory,
    enableQaMic: true
  });
  assert.equal(degradedQa.qaMode, "manual_hud_only");
  assert.equal(degradedQa.qaMicActive, false);
  assert.match(degradedQa.qaFallbackReason ?? "", /second microphone unavailable/);
  await degradedQa.stop();

  // Attempting to disable echoCancellation or noiseSuppression throws (R-AU-04).
  await assert.rejects(
    () =>
      createDualRoleMediaCapture({
        mediaDevices: {
          async getUserMedia() {
            return new FakeMediaStream("never") as unknown as MediaStream;
          }
        },
        tapFactory,
        presenterConstraints: { echoCancellation: false }
      }),
    /echoCancellation/
  );
});

test("createBrowserWebAudioTapFactory routes through muted zero-gain sink and cleans up on close", async () => {
  let gainValue = 1;
  let closed = false;
  let capturedProcessor: BrowserProcessorNodeLike | undefined;

  const fakeNode = (): BrowserAudioNodeLike => ({
    connect() {},
    disconnect() {}
  });
  const factory = createBrowserWebAudioTapFactory(() => {
    const gainNode: BrowserGainNodeLike = {
      ...fakeNode(),
      gain: {
        get value() {
          return gainValue;
        },
        set value(next: number) {
          gainValue = next;
        }
      }
    };
    const processor: BrowserProcessorNodeLike = {
      ...fakeNode(),
      onaudioprocess: null
    };
    capturedProcessor = processor;
    const ctx: BrowserAudioContextLike = {
      sampleRate: 48_000,
      destination: fakeNode(),
      createMediaStreamSource: () => fakeNode(),
      createScriptProcessor: () => processor,
      createGain: () => gainNode,
      close() {
        closed = true;
      }
    };
    return ctx;
  });

  const received: Array<{ channels: number; sampleRate: number }> = [];
  const handle = await factory(new FakeMediaStream("b1"), (channels, sampleRate) => {
    received.push({ channels: channels.length, sampleRate });
  });
  assert.equal(gainValue, 0);
  assert.ok(capturedProcessor?.onaudioprocess);
  capturedProcessor.onaudioprocess({
    inputBuffer: {
      numberOfChannels: 1,
      getChannelData: () => new Float32Array(128).fill(0.1)
    }
  });
  assert.deepEqual(received, [{ channels: 1, sampleRate: 48_000 }]);

  await handle.close();
  assert.equal(closed, true);
  assert.equal(capturedProcessor.onaudioprocess, null);
});
