import type { AsrAudioInputMode, AsrProvider } from "../asr/asr-provider.js";
import type { ListeningEvent } from "@live-presenter/contracts";
import { DropOldestBuffer } from "./drop-oldest-buffer.js";
import { PCM_CHANNEL_COUNT, PCM_SAMPLE_RATE_HZ } from "./pcm.js";
import type { AudioCaptureChannel, AudioRole, Pcm16Frame } from "./streams.js";
import {
  VadSegmenter,
  type SpeechWindow,
  type VadOutput,
  type VadSegmenterOptions
} from "./vad-segmenter.js";

export interface AudioAsrPipelineOptions {
  readonly role: AudioRole;
  readonly provider: AsrProvider;
  readonly forwardingMode?: AsrAudioInputMode;
  readonly vad?: Omit<VadSegmenterOptions, "role">;
  readonly queueCapacity?: number;
  readonly onListening?: (event: ListeningEvent) => void;
}

/**
 * Connects role-isolated audio to local VAD (`LISTENING` pulse, `R-AU-06`) and
 * a bounded drop-oldest queue feeding an `AsrProvider`. Producers never block:
 * when the consumer drains slowly, the oldest queued entries are discarded (`D-06`).
 *
 * - `"raw-pcm"` mode (default for streaming cloud ASR and `LocalWhisperAsrProvider`):
 *   forwards sequential, gapless raw PCM16 chunks so the provider owns audio
 *   segmentation without dropped consonants, duplicated overlaps, or double VAD.
 * - `"vad-windows"` mode (default for `SimulatedAsrProvider` and legacy callers):
 *   forwards voiced VAD windows emitted by `VadSegmenter`.
 */
export class AudioAsrPipeline {
  readonly role: AudioRole;
  readonly forwardingMode: AsrAudioInputMode;

  private readonly provider: AsrProvider;
  private readonly segmenter: VadSegmenter;
  private readonly windowQueue: DropOldestBuffer<SpeechWindow>;
  private readonly rawQueue: DropOldestBuffer<Int16Array>;
  private readonly onListening: ((event: ListeningEvent) => void) | undefined;

  constructor(options: AudioAsrPipelineOptions) {
    this.role = options.role;
    this.provider = options.provider;
    this.forwardingMode =
      options.forwardingMode ?? options.provider.audioInputMode ?? "vad-windows";
    this.segmenter = new VadSegmenter({ ...options.vad, role: options.role });
    const capacity = options.queueCapacity ?? (this.forwardingMode === "raw-pcm" ? 64 : 16);
    this.windowQueue = new DropOldestBuffer<SpeechWindow>(capacity);
    this.rawQueue = new DropOldestBuffer<Int16Array>(capacity);
    this.onListening = options.onListening;
  }

  pushSamples(chunk: Int16Array): VadOutput {
    const output = this.segmenter.pushSamples(chunk);
    this.emitListening(output);
    if (this.forwardingMode === "raw-pcm") {
      if (chunk.length > 0) {
        this.rawQueue.push(chunk.slice());
      }
    } else {
      for (const window of output.windows) {
        this.windowQueue.push(window);
      }
    }
    return output;
  }

  pushFrame(frame: Pcm16Frame): VadOutput {
    if (frame.role !== this.role) {
      throw new Error(
        `Role isolation violation: expected ${this.role}, got ${frame.role} (R-AU-01/R-AU-02)`
      );
    }
    const sampleRate: number = frame.sampleRate;
    const channels: number = frame.channels;
    if (sampleRate !== PCM_SAMPLE_RATE_HZ || channels !== PCM_CHANNEL_COUNT) {
      throw new Error("Audio frames must be PCM16 mono at 16 kHz");
    }
    return this.pushSamples(frame.samples);
  }

  flush(): VadOutput {
    const output = this.segmenter.flush();
    this.emitListening(output);
    if (this.forwardingMode === "vad-windows") {
      for (const window of output.windows) {
        this.windowQueue.push(window);
      }
    }
    return output;
  }

  /** Pushes queued chunks/windows synchronously to the ASR provider in order. */
  drainToProvider(): number {
    if (this.forwardingMode === "raw-pcm") {
      const chunks = this.rawQueue.drain();
      for (const chunk of chunks) {
        this.provider.pushAudioChunk(chunk);
      }
      return chunks.length;
    }
    const windows = this.windowQueue.drain();
    for (const window of windows) {
      this.provider.pushAudioChunk(window.samples);
    }
    return windows.length;
  }

  get queuedWindows(): number {
    return this.forwardingMode === "raw-pcm" ? this.rawQueue.size : this.windowQueue.size;
  }

  get droppedWindows(): number {
    return this.forwardingMode === "raw-pcm"
      ? this.rawQueue.droppedCount
      : this.windowQueue.droppedCount;
  }

  reset(): void {
    this.segmenter.reset();
    this.windowQueue.clear();
    this.rawQueue.clear();
  }

  private emitListening(output: VadOutput): void {
    for (const event of output.listeningEvents) {
      this.onListening?.(event);
    }
  }
}

/** Subscribes a role-scoped capture channel to a matching pipeline. */
export function connectCaptureChannelToPipeline(
  channel: AudioCaptureChannel,
  pipeline: AudioAsrPipeline
): () => void {
  if (channel.role !== pipeline.role) {
    throw new Error(
      `Cannot connect ${channel.role} capture to ${pipeline.role} pipeline (R-AU-01/R-AU-02)`
    );
  }
  return channel.onFrame((frame) => {
    pipeline.pushFrame(frame);
  });
}
