import { DropOldestBuffer } from "../audio/drop-oldest-buffer.js";
import { PCM_SAMPLE_RATE_HZ } from "../audio/pcm.js";
import {
  VadSegmenter,
  type VadOutput,
  type VadSegmenterOptions
} from "../audio/vad-segmenter.js";
import type { TranscriptUpdateEvent } from "@live-presenter/contracts";
import {
  DEFAULT_ASR_LANGUAGE_HINT,
  type AsrBiasUpdate,
  type AsrLanguageHint,
  type AsrProvider,
  type AsrProviderStatus,
  type AsrStartOptions,
  type AsrStatusListener,
  type TranscriptListener
} from "./asr-provider.js";
import { toErrorMessage } from "./streaming-transport.js";

const MAX_WHISPER_PROMPT_CHARS = 800;

export interface WhisperWindowRequest {
  readonly samples: Int16Array;
  readonly sampleRate: typeof PCM_SAMPLE_RATE_HZ;
  readonly initialPrompt: string;
  readonly languageHint: AsrLanguageHint;
  readonly isSegmentFinal: boolean;
}

export interface WhisperWindowResponse {
  readonly text: string;
  readonly language?: string;
}

/**
 * Injectable transcription backend for an external local or remote Whisper /
 * `faster-whisper` worker (HTTP/IPC/WASM/RunPod). Keeps Lane B free of native
 * Python/PortAudio dependencies (`D-06`).
 */
export interface WhisperWindowTranscriber {
  transcribeWindow(request: WhisperWindowRequest): Promise<WhisperWindowResponse>;
}

export interface LocalWhisperAsrProviderOptions {
  readonly transcriber: WhisperWindowTranscriber;
  readonly vad?: Omit<VadSegmenterOptions, "role">;
  readonly queueCapacity?: number;
  readonly segmentIdPrefix?: string;
  /** Emit cumulative partial transcriptions mid-utterance (default true). Set false for remote WAN workers. */
  readonly emitPartials?: boolean;
  /** Auto-flush an active utterance if no audio chunks arrive for this duration (e.g. PTT release or mic mute). */
  readonly idleFlushMs?: number;
}

interface PendingWindowJob {
  readonly segmentId: string;
  readonly samples: Int16Array;
  readonly isSegmentFinal: boolean;
}

export function buildWhisperDomainPrompt(
  domainContext: string,
  glossaryBias: readonly string[],
  maxChars: number = MAX_WHISPER_PROMPT_CHARS
): string {
  const parts: string[] = [];
  const context = domainContext.trim();
  if (context.length > 0) {
    parts.push(context);
  }
  const terms = glossaryBias.map((term) => term.trim()).filter((term) => term.length > 0);
  if (terms.length > 0) {
    parts.push(`Glossary: ${terms.join(", ")}`);
  }
  return parts.join("\n").slice(0, maxChars);
}

/**
 * Optional local/remote Whisper / `faster-whisper` adapter behind `AsrProvider` (`D-06`).
 *
 * - Declares `audioInputMode = "raw-pcm"` so `AudioAsrPipeline` forwards gapless
 *   PCM16 audio and avoids double-VAD degradation.
 * - Gates silence with `VadSegmenter` (with onset pre-roll and intra-speech
 *   consonant preservation) so silence never causes Whisper hallucinations.
 * - Sends the full finalized utterance on segment end (never just the tail
 *   window) and cumulative speech on partials when `emitPartials` is enabled.
 * - Uses a bounded `DropOldestBuffer` so producers never block on slow inference.
 * - Builds a bounded domain + glossary `initialPrompt` and defaults to multilingual
 *   `"auto"` (never hardcoding Spanish).
 * - Keeps listening after a failed transcription: reports `degraded` once per
 *   outage, drops the failed window, and reports `listening` again before the
 *   next successful transcript (`R-AU-07`, `R-RT-10`).
 */
export class LocalWhisperAsrProvider implements AsrProvider {
  readonly audioInputMode = "raw-pcm" as const;

  private readonly transcriber: WhisperWindowTranscriber;
  private readonly segmenter: VadSegmenter;
  private readonly queue: DropOldestBuffer<PendingWindowJob>;
  private readonly segmentIdPrefix: string;
  private readonly emitPartials: boolean;
  private readonly idleFlushMs: number | undefined;
  private readonly transcriptListeners = new Set<TranscriptListener>();
  private readonly statusListeners = new Set<AsrStatusListener>();

  private listening = false;
  private degraded = false;
  private draining = false;
  private drainPromise: Promise<void> | undefined;
  private idleFlushTimer: ReturnType<typeof setTimeout> | undefined;
  private segmentCounter = 0;
  private currentSegmentId: string | undefined;
  private domainContext = "";
  private glossaryBias: string[] = [];
  private languageHint: AsrLanguageHint = DEFAULT_ASR_LANGUAGE_HINT;

  constructor(options: LocalWhisperAsrProviderOptions) {
    if (
      options.idleFlushMs !== undefined &&
      (!Number.isFinite(options.idleFlushMs) || options.idleFlushMs <= 0)
    ) {
      throw new RangeError("idleFlushMs must be a positive finite number");
    }
    this.transcriber = options.transcriber;
    this.segmenter = new VadSegmenter({
      frameMs: 20,
      windowMs: 480,
      overlapMs: 160,
      silenceTimeoutMs: 240,
      maxSegmentMs: 4_000,
      preRollFrames: 2,
      preserveIntraSpeechSilence: true,
      ...options.vad
    });
    this.queue = new DropOldestBuffer<PendingWindowJob>(options.queueCapacity ?? 8);
    this.segmentIdPrefix = options.segmentIdPrefix ?? "whisper";
    this.emitPartials = options.emitPartials ?? true;
    this.idleFlushMs = options.idleFlushMs;
  }

  get droppedWindows(): number {
    return this.queue.droppedCount;
  }

  async start(options: AsrStartOptions): Promise<void> {
    if (this.listening) {
      throw new Error("LocalWhisperAsrProvider is already started");
    }
    const languageHint = options.languageHint ?? DEFAULT_ASR_LANGUAGE_HINT;
    if (languageHint !== "es" && languageHint !== "en" && languageHint !== "auto") {
      throw new Error(`Unsupported languageHint: ${String(languageHint)}`);
    }
    if (options.domainContext.trim().length === 0) {
      throw new Error("domainContext must not be empty");
    }
    this.domainContext = options.domainContext;
    this.glossaryBias = [...options.glossaryBias];
    this.languageHint = languageHint;
    this.clearIdleFlushTimer();
    this.segmenter.reset();
    this.queue.reset();
    this.currentSegmentId = undefined;
    this.degraded = false;
    this.listening = true;
    this.emitStatus({ state: "listening" });
  }

  async stop(): Promise<void> {
    this.listening = false;
    this.clearIdleFlushTimer();
    this.segmenter.reset();
    this.queue.clear();
    this.currentSegmentId = undefined;
    if (this.drainPromise !== undefined) {
      await this.drainPromise;
    }
    this.emitStatus({ state: "stopped" });
  }

  pushAudioChunk(chunk: Int16Array): void {
    if (!this.listening) {
      throw new Error("LocalWhisperAsrProvider is not listening");
    }
    if (chunk.length === 0) {
      return;
    }
    const output = this.segmenter.pushSamples(chunk);
    this.handleVadOutput(output);
    this.syncIdleFlushTimer();
  }

  /** Flushes any buffered speech tail and awaits pending window transcriptions. */
  async flush(): Promise<void> {
    this.clearIdleFlushTimer();
    if (!this.listening) {
      return;
    }
    const output = this.segmenter.flush();
    this.handleVadOutput(output);
    if (this.drainPromise !== undefined) {
      await this.drainPromise;
    }
  }

  updateBias(update: AsrBiasUpdate): void {
    if (update.domainContext !== undefined && update.domainContext.trim().length > 0) {
      this.domainContext = update.domainContext;
    }
    if (update.glossaryBias !== undefined) {
      this.glossaryBias = [...update.glossaryBias];
    }
  }

  onTranscript(listener: TranscriptListener): () => void {
    this.transcriptListeners.add(listener);
    return () => {
      this.transcriptListeners.delete(listener);
    };
  }

  onStatus(listener: AsrStatusListener): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private ensureSegmentId(): string {
    if (this.currentSegmentId === undefined) {
      this.segmentCounter += 1;
      this.currentSegmentId = `${this.segmentIdPrefix}_${String(this.segmentCounter).padStart(3, "0")}`;
    }
    return this.currentSegmentId;
  }

  private handleVadOutput(output: VadOutput): void {
    if (output.segments.length > 0) {
      for (const segment of output.segments) {
        const segmentId = this.ensureSegmentId();
        this.queue.push({
          segmentId,
          samples: segment.samples,
          isSegmentFinal: true
        });
        this.currentSegmentId = undefined;
      }
    } else if (output.windows.length > 0) {
      const segmentId = this.ensureSegmentId();
      if (this.emitPartials) {
        const active = this.segmenter.getActiveSegmentSamples();
        for (const window of output.windows) {
          const end = Math.min(active.length, window.endSample);
          const samples = end > 0 ? active.slice(0, end) : window.samples;
          this.queue.push({
            segmentId,
            samples,
            isSegmentFinal: false
          });
        }
      }
    }

    if (this.queue.size > 0 && !this.draining) {
      this.drainPromise = this.drainQueue();
    }
  }

  private syncIdleFlushTimer(): void {
    this.clearIdleFlushTimer();
    if (this.idleFlushMs === undefined || !this.listening || !this.segmenter.isInSpeech) {
      return;
    }
    this.idleFlushTimer = setTimeout(() => {
      this.idleFlushTimer = undefined;
      if (this.listening && this.segmenter.isInSpeech) {
        void this.flush();
      }
    }, this.idleFlushMs);
  }

  private clearIdleFlushTimer(): void {
    if (this.idleFlushTimer !== undefined) {
      clearTimeout(this.idleFlushTimer);
      this.idleFlushTimer = undefined;
    }
  }

  private async drainQueue(): Promise<void> {
    this.draining = true;
    try {
      while (this.listening && this.queue.size > 0) {
        const jobs = this.queue.drain();
        for (const job of jobs) {
          if (!this.listening) {
            return;
          }
          await this.runJob(job);
        }
      }
    } finally {
      this.draining = false;
      this.drainPromise = undefined;
    }
  }

  private async runJob(job: PendingWindowJob): Promise<void> {
    const initialPrompt = buildWhisperDomainPrompt(this.domainContext, this.glossaryBias);
    let response: WhisperWindowResponse;
    let text: string;
    try {
      response = await this.transcriber.transcribeWindow({
        samples: job.samples,
        sampleRate: PCM_SAMPLE_RATE_HZ,
        initialPrompt,
        languageHint: this.languageHint,
        isSegmentFinal: job.isSegmentFinal
      });
      text = response.text.trim();
    } catch (error) {
      if (this.listening && !this.degraded) {
        this.degraded = true;
        this.emitStatus({
          state: "degraded",
          reason: `Local Whisper transcription failed: ${toErrorMessage(error)}`
        });
      }
      return;
    }

    // Leave safe-hold before emitting, so this transcript can be routed.
    if (this.listening && this.degraded) {
      this.degraded = false;
      this.emitStatus({ state: "listening" });
    }
    if (text.length === 0) {
      return;
    }
    const language =
      response.language !== undefined && response.language.trim().length >= 2
        ? response.language.trim()
        : this.languageHint === "es" || this.languageHint === "en"
          ? this.languageHint
          : "und";

    const frame: TranscriptUpdateEvent = {
      type: "TRANSCRIPT_UPDATE",
      segment_id: job.segmentId,
      text,
      is_final: job.isSegmentFinal,
      language
    };
    for (const listener of [...this.transcriptListeners]) {
      listener(frame);
    }
  }

  private emitStatus(status: AsrProviderStatus): void {
    for (const listener of [...this.statusListeners]) {
      listener(status);
    }
  }
}
