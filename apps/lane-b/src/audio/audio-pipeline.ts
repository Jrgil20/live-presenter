import type { AsrProvider } from "../asr/asr-provider.js";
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
  readonly vad?: Omit<VadSegmenterOptions, "role">;
  readonly queueCapacity?: number;
  readonly onListening?: (event: ListeningEvent) => void;
}

/**
 * Connects role-isolated audio to VAD/segmentation and a bounded drop-oldest
 * window queue feeding an `AsrProvider`. Producers never block: when the
 * consumer drains slowly, the oldest queued windows are discarded (D-06).
 */
export class AudioAsrPipeline {
  readonly role: AudioRole;

  private readonly provider: AsrProvider;
  private readonly segmenter: VadSegmenter;
  private readonly queue: DropOldestBuffer<SpeechWindow>;
  private readonly onListening: ((event: ListeningEvent) => void) | undefined;

  constructor(options: AudioAsrPipelineOptions) {
    this.role = options.role;
    this.provider = options.provider;
    this.segmenter = new VadSegmenter({ ...options.vad, role: options.role });
    this.queue = new DropOldestBuffer<SpeechWindow>(options.queueCapacity ?? 16);
    this.onListening = options.onListening;
  }

  pushSamples(chunk: Int16Array): VadOutput {
    const output = this.segmenter.pushSamples(chunk);
    this.handleOutput(output);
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
    this.handleOutput(output);
    return output;
  }

  /** Pushes queued windows synchronously to the ASR provider in order. */
  drainToProvider(): number {
    const windows = this.queue.drain();
    for (const window of windows) {
      this.provider.pushAudioChunk(window.samples);
    }
    return windows.length;
  }

  get queuedWindows(): number {
    return this.queue.size;
  }

  get droppedWindows(): number {
    return this.queue.droppedCount;
  }

  reset(): void {
    this.segmenter.reset();
    this.queue.clear();
  }

  private handleOutput(output: VadOutput): void {
    for (const event of output.listeningEvents) {
      this.onListening?.(event);
    }
    for (const window of output.windows) {
      this.queue.push(window);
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
