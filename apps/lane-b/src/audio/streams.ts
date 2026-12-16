import {
  DEFAULT_PCM_FRAME_MS,
  PCM_CHANNEL_COUNT,
  PCM_SAMPLE_RATE_HZ,
  PcmFrameAssembler,
  samplesForDurationMs
} from "./pcm.js";

export type AudioRole = "mic_presenter" | "mic_qa";

export const ISOLATED_AUDIO_ROLES: readonly AudioRole[] = ["mic_presenter", "mic_qa"];

export const MANDATORY_AUDIO_CONSTRAINTS = {
  echoCancellation: true,
  noiseSuppression: true
} as const;

export interface AudioStreamConfig {
  role: AudioRole;
  constraints: MediaTrackConstraints & typeof MANDATORY_AUDIO_CONSTRAINTS;
}

export interface Pcm16Frame {
  readonly role: AudioRole;
  readonly sequence: number;
  readonly samples: Int16Array;
  readonly sampleRate: typeof PCM_SAMPLE_RATE_HZ;
  readonly channels: typeof PCM_CHANNEL_COUNT;
}

export type Pcm16FrameListener = (frame: Pcm16Frame) => void;

export interface AudioCaptureChannel {
  readonly role: AudioRole;
  readonly config: AudioStreamConfig;
  readonly frameDurationMs: number;
  onFrame(listener: Pcm16FrameListener): () => void;
  pushChunk(chunk: Int16Array): void;
  reset(): void;
}

export interface PushToTalkAudioCaptureChannel extends AudioCaptureChannel {
  readonly pressed: boolean;
  setPushToTalkPressed(pressed: boolean): void;
}

export interface MediaDevicesLike {
  getUserMedia(constraints: MediaStreamConstraints): Promise<MediaStream>;
}

export function buildPresenterAudioConfig(): AudioStreamConfig {
  return {
    role: "mic_presenter",
    constraints: { ...MANDATORY_AUDIO_CONSTRAINTS }
  };
}

export function buildQaAudioConfig(): AudioStreamConfig {
  return {
    role: "mic_qa",
    constraints: { ...MANDATORY_AUDIO_CONSTRAINTS }
  };
}

export function assertMandatoryAudioConstraints(
  constraints: Partial<MediaTrackConstraints>
): void {
  if (constraints.echoCancellation !== true) {
    throw new Error("echoCancellation: true is mandatory on every capture stream (R-AU-04)");
  }
  if (constraints.noiseSuppression !== true) {
    throw new Error("noiseSuppression: true is mandatory on every capture stream (R-AU-04)");
  }
}

/**
 * Requests a browser/media microphone stream while preserving role isolation
 * and the mandatory echo/noise constraints (R-AU-04). Kept injectable so tests
 * and non-browser hosts never require a real microphone.
 */
export async function requestAudioCapture(
  config: AudioStreamConfig,
  mediaDevices: MediaDevicesLike
): Promise<MediaStream> {
  if (!ISOLATED_AUDIO_ROLES.includes(config.role)) {
    throw new Error(`Unknown audio role: ${String(config.role)}`);
  }
  assertMandatoryAudioConstraints(config.constraints);
  return mediaDevices.getUserMedia({
    audio: {
      ...config.constraints,
      echoCancellation: true,
      noiseSuppression: true
    }
  });
}

/**
 * Role-scoped PCM16 capture channel. It converts arbitrary input chunks into
 * fixed 16 kHz mono frames with monotonic sequence numbers and delivers them
 * only to listeners registered on this role.
 */
export class Pcm16CaptureChannel implements AudioCaptureChannel {
  readonly role: AudioRole;
  readonly config: AudioStreamConfig;
  readonly frameDurationMs: number;

  private readonly assembler: PcmFrameAssembler;
  private readonly listeners = new Set<Pcm16FrameListener>();
  private nextSequence = 0;

  constructor(config: AudioStreamConfig, frameDurationMs: number = DEFAULT_PCM_FRAME_MS) {
    if (!ISOLATED_AUDIO_ROLES.includes(config.role)) {
      throw new Error(`Unknown audio role: ${String(config.role)}`);
    }
    assertMandatoryAudioConstraints(config.constraints);
    this.config = config;
    this.role = config.role;
    this.frameDurationMs = frameDurationMs;
    this.assembler = new PcmFrameAssembler(samplesForDurationMs(frameDurationMs));
  }

  protected shouldAcceptInput(): boolean {
    return true;
  }

  onFrame(listener: Pcm16FrameListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  pushChunk(chunk: Int16Array): void {
    if (!this.shouldAcceptInput() || chunk.length === 0) {
      return;
    }
    const frames = this.assembler.push(chunk);
    for (const samples of frames) {
      const frame: Pcm16Frame = {
        role: this.role,
        sequence: this.nextSequence,
        samples,
        sampleRate: PCM_SAMPLE_RATE_HZ,
        channels: PCM_CHANNEL_COUNT
      };
      this.nextSequence += 1;
      for (const listener of [...this.listeners]) {
        listener(frame);
      }
    }
  }

  reset(): void {
    this.assembler.reset();
  }
}

class PushToTalkPcm16CaptureChannel
  extends Pcm16CaptureChannel
  implements PushToTalkAudioCaptureChannel
{
  private isPressed = false;

  constructor(frameDurationMs: number = DEFAULT_PCM_FRAME_MS) {
    super(buildQaAudioConfig(), frameDurationMs);
  }

  get pressed(): boolean {
    return this.isPressed;
  }

  setPushToTalkPressed(pressed: boolean): void {
    if (pressed === this.isPressed) {
      return;
    }
    this.isPressed = pressed;
    if (!pressed) {
      this.reset();
    }
  }

  protected override shouldAcceptInput(): boolean {
    return this.isPressed;
  }
}

export function createPresenterCaptureChannel(
  frameDurationMs: number = DEFAULT_PCM_FRAME_MS
): AudioCaptureChannel {
  return new Pcm16CaptureChannel(buildPresenterAudioConfig(), frameDurationMs);
}

export function createQaCaptureChannel(
  frameDurationMs: number = DEFAULT_PCM_FRAME_MS
): PushToTalkAudioCaptureChannel {
  return new PushToTalkPcm16CaptureChannel(frameDurationMs);
}
