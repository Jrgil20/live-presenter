import { DropOldestBuffer } from "../audio/drop-oldest-buffer.js";
import { PCM_SAMPLE_RATE_HZ } from "../audio/pcm.js";
import { VadSegmenter, type VadSegmenterOptions } from "../audio/vad-segmenter.js";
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
 * Injectable transcription backend for an external local Whisper /
 * `faster-whisper` worker (HTTP/IPC/WASM). Keeps Lane B free of native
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
 * Optional local Whisper / `faster-whisper` adapter behind `AsrProvider` (`D-06`).
 *
 * - Gates audio with `VadSegmenter` using short overlapping windows (never 20 s
 *   chunks or 0.8 s silence timeouts) so silence never causes Whisper hallucinations.
 * - Uses a bounded `DropOldestBuffer` so producers never block on slow inference.
 * - Builds a bounded domain + glossary `initialPrompt` and defaults to multilingual
 *   `"auto"` (never hardcoding Spanish).
 * - Synthesizes one stable `segment_id` across partial windows and finalization.
 */
export class LocalWhisperAsrProvider implements AsrProvider {
  private readonly transcriber: WhisperWindowTranscriber;
  private readonly segmenter: VadSegmenter;
  private readonly queue: DropOldestBuffer<PendingWindowJob>;
  private readonly segmentIdPrefix: string;
  private readonly transcriptListeners = new Set<TranscriptListener>();
  private readonly statusListeners = new Set<AsrStatusListener>();

  private listening = false;
  private draining = false;
  private drainPromise: Promise<void> | undefined;
  private segmentCounter = 0;
  private currentSegmentId: string | undefined;
  private domainContext = "";
  private glossaryBias: string[] = [];
  private languageHint: AsrLanguageHint = DEFAULT_ASR_LANGUAGE_HINT;

  constructor(options: LocalWhisperAsrProviderOptions) {
    this.transcriber = options.transcriber;
    this.segmenter = new VadSegmenter({
      frameMs: 20,
      windowMs: 480,
      overlapMs: 160,
      silenceTimeoutMs: 240,
      maxSegmentMs: 4_000,
      ...options.vad
    });
    this.queue = new DropOldestBuffer<PendingWindowJob>(options.queueCapacity ?? 8);
    this.segmentIdPrefix = options.segmentIdPrefix ?? "whisper";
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
    this.segmenter.reset();
    this.queue.reset();
    this.currentSegmentId = undefined;
    this.listening = true;
    this.emitStatus({ state: "listening" });
  }

  async stop(): Promise<void> {
    this.listening = false;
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
    this.enqueueVadOutput(output.windows.map((window) => window.samples), output.segments.length > 0);
  }

  /** Flushes any buffered speech tail and awaits pending window transcriptions. */
  async flush(): Promise<void> {
    if (!this.listening) {
      return;
    }
    const output = this.segmenter.flush();
    this.enqueueVadOutput(output.windows.map((window) => window.samples), output.segments.length > 0);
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

  private enqueueVadOutput(windows: readonly Int16Array[], segmentFinalized: boolean): void {
    if (windows.length === 0 && !segmentFinalized) {
      return;
    }
    if (this.currentSegmentId === undefined) {
      this.segmentCounter += 1;
      this.currentSegmentId = `${this.segmentIdPrefix}_${String(this.segmentCounter).padStart(3, "0")}`;
    }
    const segmentId = this.currentSegmentId;

    for (let index = 0; index < windows.length; index += 1) {
      const samples = windows[index];
      if (samples === undefined) {
        continue;
      }
      const isLast = index === windows.length - 1;
      this.queue.push({
        segmentId,
        samples,
        isSegmentFinal: segmentFinalized && isLast
      });
    }

    if (segmentFinalized) {
      this.currentSegmentId = undefined;
    }

    if (!this.draining) {
      this.drainPromise = this.drainQueue();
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
    try {
      response = await this.transcriber.transcribeWindow({
        samples: job.samples,
        sampleRate: PCM_SAMPLE_RATE_HZ,
        initialPrompt,
        languageHint: this.languageHint,
        isSegmentFinal: job.isSegmentFinal
      });
    } catch (error) {
      this.listening = false;
      this.emitStatus({
        state: "degraded",
        reason: `Local Whisper transcription failed: ${toErrorMessage(error)}`
      });
      return;
    }

    const text = response.text.trim();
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
