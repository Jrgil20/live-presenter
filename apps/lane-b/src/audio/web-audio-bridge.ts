import {
  DEFAULT_PCM_FRAME_MS,
  PCM_SAMPLE_RATE_HZ,
  StatefulLinearResampler,
  downmixToMono,
  float32ToPcm16
} from "./pcm.js";
import {
  MANDATORY_AUDIO_CONSTRAINTS,
  assertMandatoryAudioConstraints,
  buildPresenterAudioConfig,
  buildQaAudioConfig,
  createPresenterCaptureChannel,
  createQaCaptureChannel,
  requestAudioCapture,
  type AudioCaptureChannel,
  type AudioStreamConfig,
  type MediaDevicesLike,
  type PushToTalkAudioCaptureChannel
} from "./streams.js";

export interface MediaStreamTrackLike {
  stop(): void;
  readonly kind?: string;
  readonly readyState?: string;
}

export interface MediaStreamLike {
  getTracks(): readonly MediaStreamTrackLike[];
  getAudioTracks?(): readonly MediaStreamTrackLike[];
}

export type FloatPcmChunkHandler = (
  channels: readonly Float32Array[],
  sampleRateHz: number
) => void;

export interface WebAudioTapHandle {
  close(): Promise<void> | void;
}

/**
 * Injectable bridge from a `MediaStream` to raw Float32 PCM chunks.
 * In a browser this wraps `AudioContext` + `MediaStreamAudioSourceNode` +
 * an `AudioWorkletNode` or processor node; in tests a deterministic fake
 * delivers scripted chunks at 16 kHz, 44.1 kHz or 48 kHz.
 */
export type WebAudioTapFactory = (
  stream: MediaStreamLike,
  onAudioChunk: FloatPcmChunkHandler
) => WebAudioTapHandle | Promise<WebAudioTapHandle>;

export interface BrowserAudioBufferLike {
  readonly numberOfChannels: number;
  getChannelData(channel: number): Float32Array;
}

export interface BrowserAudioProcessingEventLike {
  readonly inputBuffer: BrowserAudioBufferLike;
}

export interface BrowserAudioNodeLike {
  connect(destination: BrowserAudioNodeLike): void;
  disconnect(): void;
}

export interface BrowserProcessorNodeLike extends BrowserAudioNodeLike {
  onaudioprocess: ((event: BrowserAudioProcessingEventLike) => void) | null;
}

export interface BrowserGainNodeLike extends BrowserAudioNodeLike {
  readonly gain: { value: number };
}

export interface BrowserAudioContextLike {
  readonly sampleRate: number;
  readonly destination: BrowserAudioNodeLike;
  createMediaStreamSource(stream: MediaStreamLike): BrowserAudioNodeLike;
  createScriptProcessor(
    bufferSize: number,
    inputChannels: number,
    outputChannels: number
  ): BrowserProcessorNodeLike;
  createGain(): BrowserGainNodeLike;
  close(): Promise<void> | void;
}

/**
 * Builds a browser `WebAudioTapFactory` against minimal structural Web Audio
 * interfaces. Routes through a muted zero-gain sink so live microphone audio
 * is never echoed through room speakers.
 */
export function createBrowserWebAudioTapFactory(
  createContext: (options: { readonly sampleRate: number }) => BrowserAudioContextLike,
  bufferSize = 1024
): WebAudioTapFactory {
  return (stream, onAudioChunk) => {
    const context = createContext({ sampleRate: PCM_SAMPLE_RATE_HZ });
    const source = context.createMediaStreamSource(stream);
    const processor = context.createScriptProcessor(bufferSize, 1, 1);
    const mutedSink = context.createGain();
    mutedSink.gain.value = 0;

    processor.onaudioprocess = (event) => {
      const input = event.inputBuffer;
      const channels: Float32Array[] = [];
      for (let index = 0; index < input.numberOfChannels; index += 1) {
        channels.push(input.getChannelData(index));
      }
      onAudioChunk(channels, context.sampleRate);
    };

    source.connect(processor);
    processor.connect(mutedSink);
    mutedSink.connect(context.destination);

    return {
      async close() {
        processor.onaudioprocess = null;
        source.disconnect();
        processor.disconnect();
        mutedSink.disconnect();
        await context.close();
      }
    };
  };
}

export interface MediaStreamBridgeHandle {
  stop(): Promise<void>;
}

/**
 * Connects a `MediaStream` to an existing role-scoped `AudioCaptureChannel`,
 * downmixing multi-channel input to mono, resampling to 16 kHz when needed,
 * and converting Float32 samples into signed PCM16 frames.
 */
export async function connectMediaStreamToCaptureChannel(
  stream: MediaStreamLike,
  channel: AudioCaptureChannel,
  tapFactory: WebAudioTapFactory
): Promise<MediaStreamBridgeHandle> {
  let resampler: StatefulLinearResampler | undefined;
  let stopped = false;

  const tap = await tapFactory(stream, (channels, sampleRateHz) => {
    if (stopped || channels.length === 0) {
      return;
    }
    const mono = downmixToMono(channels);
    if (mono.length === 0) {
      return;
    }
    if (resampler === undefined || resampler.inputSampleRateHz !== sampleRateHz) {
      resampler = new StatefulLinearResampler(sampleRateHz, PCM_SAMPLE_RATE_HZ);
    }
    const resampled = resampler.process(mono);
    if (resampled.length === 0) {
      return;
    }
    channel.pushChunk(float32ToPcm16(resampled));
  });

  return {
    async stop() {
      if (stopped) {
        return;
      }
      stopped = true;
      await tap.close();
      for (const track of stream.getTracks()) {
        track.stop();
      }
    }
  };
}

export interface DualRoleMediaCaptureOptions {
  readonly mediaDevices: MediaDevicesLike;
  readonly tapFactory: WebAudioTapFactory;
  readonly frameDurationMs?: number;
  readonly presenterConstraints?: Partial<MediaTrackConstraints>;
  readonly enableQaMic?: boolean;
  readonly qaConstraints?: Partial<MediaTrackConstraints>;
}

export interface DualRoleMediaCaptureSession {
  readonly presenterChannel: AudioCaptureChannel;
  readonly qaChannel: PushToTalkAudioCaptureChannel;
  readonly qaMode: "push_to_talk" | "manual_hud_only";
  readonly qaMicActive: boolean;
  readonly qaFallbackReason?: string;
  setPushToTalkPressed(pressed: boolean): void;
  stop(): Promise<void>;
}

function mergeMandatoryConstraints(
  base: AudioStreamConfig,
  extra?: Partial<MediaTrackConstraints>
): AudioStreamConfig {
  if (extra !== undefined) {
    if (extra.echoCancellation === false || extra.noiseSuppression === false) {
      assertMandatoryAudioConstraints({
        echoCancellation: extra.echoCancellation ?? true,
        noiseSuppression: extra.noiseSuppression ?? true
      });
    }
  }
  return {
    role: base.role,
    constraints: {
      ...(extra ?? {}),
      ...MANDATORY_AUDIO_CONSTRAINTS
    }
  };
}

/**
 * Starts role-isolated live capture from `getUserMedia` into PCM16 mono 16 kHz
 * channels (`R-AU-01..R-AU-04`, `R-AU-07`).
 *
 * - Enforces `echoCancellation: true` and `noiseSuppression: true` on all streams.
 * - Keeps `mic_presenter` and push-to-talk `mic_qa` completely isolated.
 * - If `mic_qa` is omitted or fails to open, degrades cleanly to
 *   `qaMode: "manual_hud_only"` without disrupting `mic_presenter`.
 */
export async function createDualRoleMediaCapture(
  options: DualRoleMediaCaptureOptions
): Promise<DualRoleMediaCaptureSession> {
  const frameDurationMs = options.frameDurationMs ?? DEFAULT_PCM_FRAME_MS;
  const presenterConfig = mergeMandatoryConstraints(
    buildPresenterAudioConfig(),
    options.presenterConstraints
  );
  const presenterChannel = createPresenterCaptureChannel(frameDurationMs);
  const qaChannel = createQaCaptureChannel(frameDurationMs);

  const presenterStream = (await requestAudioCapture(
    presenterConfig,
    options.mediaDevices
  )) as unknown as MediaStreamLike;
  const presenterBridge = await connectMediaStreamToCaptureChannel(
    presenterStream,
    presenterChannel,
    options.tapFactory
  );

  let qaBridge: MediaStreamBridgeHandle | undefined;
  let qaMicActive = false;
  let qaFallbackReason: string | undefined;

  if (options.enableQaMic === true) {
    const qaConfig = mergeMandatoryConstraints(buildQaAudioConfig(), options.qaConstraints);
    try {
      const qaStream = (await requestAudioCapture(
        qaConfig,
        options.mediaDevices
      )) as unknown as MediaStreamLike;
      qaBridge = await connectMediaStreamToCaptureChannel(
        qaStream,
        qaChannel,
        options.tapFactory
      );
      qaMicActive = true;
    } catch (error) {
      qaMicActive = false;
      qaFallbackReason = error instanceof Error ? error.message : String(error);
    }
  }

  return {
    presenterChannel,
    qaChannel,
    qaMode: qaMicActive ? "push_to_talk" : "manual_hud_only",
    qaMicActive,
    ...(qaFallbackReason === undefined ? {} : { qaFallbackReason }),
    setPushToTalkPressed(pressed: boolean) {
      if (!qaMicActive) {
        return;
      }
      qaChannel.setPushToTalkPressed(pressed);
    },
    async stop() {
      qaChannel.setPushToTalkPressed(false);
      await presenterBridge.stop();
      if (qaBridge !== undefined) {
        await qaBridge.stop();
      }
    }
  };
}
