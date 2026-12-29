import type { TranscriptUpdateEvent } from "@live-presenter/contracts";
import {
  DEFAULT_ASR_LANGUAGE_HINT,
  type AsrLanguageHint,
  type AsrProvider,
  type AsrProviderStatus,
  type AsrStartOptions,
  type AsrStatusListener,
  type TranscriptListener
} from "./asr-provider.js";
import { normalizeKeyterms, pcm16ToBytes, toErrorMessage } from "./streaming-transport.js";

export const GOOGLE_CLOUD_STT_V2_MODEL = "chirp_3";
export const GOOGLE_CLOUD_STT_V2_DEFAULT_REGION = "us";
/** Safe upper bound below Google Cloud STT V2's documented 25 KB streaming request limit. */
export const MAX_GOOGLE_STT_V2_AUDIO_REQUEST_BYTES = 16_000;

const MAX_CHIRP3_ADAPTATION_PHRASES = 1_000;
const MAX_CHIRP3_PHRASE_CHARS = 100;

export type GoogleSttV2EndpointingSensitivity = "STANDARD" | "SHORT" | "SUPERSHORT";

/**
 * Configuration handed to an injected Google Cloud STT V2 streaming transport.
 * `Speech.StreamingRecognize` is gRPC-only, so Lane B keeps the wire client
 * behind this injectable boundary (for example a local gRPC proxy).
 */
export interface GoogleSttV2StreamOpenRequest {
  readonly projectId: string;
  readonly region: string;
  readonly recognizer: string;
  readonly apiEndpoint: string;
  readonly model: string;
  readonly languageCodes: readonly string[];
  readonly domainContext: string;
  readonly adaptationPhrases: readonly string[];
  readonly interimResults: boolean;
  readonly endpointingSensitivity: GoogleSttV2EndpointingSensitivity;
}

export interface GoogleSttV2Stream {
  writeAudio(pcm16LittleEndian: Uint8Array): void;
  close(): void;
  onResponse(listener: (response: unknown) => void): () => void;
  onError(listener: (error: Error) => void): () => void;
}

export type GoogleSttV2StreamFactory = (
  request: GoogleSttV2StreamOpenRequest
) => GoogleSttV2Stream | Promise<GoogleSttV2Stream>;

export interface GoogleCloudSttV2AsrProviderOptions {
  readonly projectId: string;
  readonly region?: string;
  readonly model?: string;
  readonly streamFactory: GoogleSttV2StreamFactory;
  readonly endpointingSensitivity?: GoogleSttV2EndpointingSensitivity;
  readonly segmentIdPrefix?: string;
}

interface ParsedGoogleResult {
  readonly transcript: string;
  readonly isFinal: boolean;
  readonly languageCode?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function resolveLanguageCodes(languageHint: AsrLanguageHint): string[] {
  if (languageHint === "es") {
    return ["es-ES"];
  }
  if (languageHint === "en") {
    return ["en-US"];
  }
  return ["auto"];
}

function extractResults(response: unknown): ParsedGoogleResult[] {
  if (!isRecord(response) || !Array.isArray(response.results)) {
    return [];
  }
  const parsed: ParsedGoogleResult[] = [];
  for (const rawResult of response.results) {
    if (!isRecord(rawResult) || !Array.isArray(rawResult.alternatives)) {
      continue;
    }
    const first = rawResult.alternatives[0];
    if (!isRecord(first) || typeof first.transcript !== "string") {
      continue;
    }
    const transcript = first.transcript.trim();
    if (transcript.length === 0) {
      continue;
    }
    const isFinal = rawResult.is_final === true || rawResult.isFinal === true;
    const rawLanguage =
      rawResult.language_code ??
      rawResult.languageCode ??
      first.language_code ??
      first.languageCode;
    const languageCode =
      typeof rawLanguage === "string" && rawLanguage.trim().length >= 2
        ? rawLanguage.trim()
        : undefined;
    parsed.push({
      transcript,
      isFinal,
      ...(languageCode === undefined ? {} : { languageCode })
    });
  }
  return parsed;
}

/**
 * Google Cloud Speech-to-Text V2 `chirp_3` streaming adapter behind `AsrProvider`.
 *
 * Verified against official Google documentation on 2026-12-16:
 * - Streaming recognition is available through gRPC `StreamingRecognize` only.
 * - `chirp_3` requires a regional endpoint such as `us-speech.googleapis.com`.
 * - Each audio request is capped at 25 KB; a stream can stay open up to 5 minutes.
 * - `language_codes=["auto"]` enables language-agnostic transcription.
 * - Personalization supports `PhraseSet` adaptation and a Preview custom prompt.
 *
 * The actual gRPC wire client is intentionally injected (for example through a
 * server-side proxy) instead of adding native dependencies to Lane B.
 */
export class GoogleCloudSttV2AsrProvider implements AsrProvider {
  readonly audioInputMode = "raw-pcm" as const;

  private readonly projectId: string;
  private readonly region: string;
  private readonly model: string;
  private readonly streamFactory: GoogleSttV2StreamFactory;
  private readonly endpointingSensitivity: GoogleSttV2EndpointingSensitivity;
  private readonly segmentIdPrefix: string;

  private readonly transcriptListeners = new Set<TranscriptListener>();
  private readonly statusListeners = new Set<AsrStatusListener>();

  private stream: GoogleSttV2Stream | undefined;
  private listening = false;
  private stopping = false;
  private failed = false;
  private startOptions: AsrStartOptions | undefined;
  private resolvedLanguageHint: AsrLanguageHint = DEFAULT_ASR_LANGUAGE_HINT;
  private segmentCounter = 0;
  private currentSegmentId: string | undefined;

  constructor(options: GoogleCloudSttV2AsrProviderOptions) {
    if (options.projectId.trim().length === 0) {
      throw new Error("Google Cloud projectId must not be empty");
    }
    this.projectId = options.projectId.trim();
    const region = (options.region ?? GOOGLE_CLOUD_STT_V2_DEFAULT_REGION).trim();
    if (region.length === 0) {
      throw new Error("Google Cloud region must not be empty");
    }
    this.region = region;
    this.model = options.model ?? GOOGLE_CLOUD_STT_V2_MODEL;
    this.streamFactory = options.streamFactory;
    this.endpointingSensitivity = options.endpointingSensitivity ?? "STANDARD";
    this.segmentIdPrefix = options.segmentIdPrefix ?? "gstt";
  }

  async start(options: AsrStartOptions): Promise<void> {
    if (this.listening || this.stream !== undefined) {
      throw new Error("GoogleCloudSttV2AsrProvider is already started");
    }
    const languageHint = options.languageHint ?? DEFAULT_ASR_LANGUAGE_HINT;
    if (languageHint !== "es" && languageHint !== "en" && languageHint !== "auto") {
      throw new Error(`Unsupported languageHint: ${String(languageHint)}`);
    }
    if (options.domainContext.trim().length === 0) {
      throw new Error("domainContext must not be empty");
    }

    this.startOptions = {
      domainContext: options.domainContext,
      glossaryBias: [...options.glossaryBias],
      languageHint
    };
    this.resolvedLanguageHint = languageHint;
    this.stopping = false;
    this.failed = false;
    this.listening = false;
    this.segmentCounter = 0;
    this.currentSegmentId = undefined;
    this.emitStatus({ state: "connecting" });

    const request: GoogleSttV2StreamOpenRequest = {
      projectId: this.projectId,
      region: this.region,
      recognizer: `projects/${this.projectId}/locations/${this.region}/recognizers/_`,
      apiEndpoint: `${this.region}-speech.googleapis.com`,
      model: this.model,
      languageCodes: resolveLanguageCodes(languageHint),
      domainContext: options.domainContext.trim(),
      adaptationPhrases: normalizeKeyterms(options.glossaryBias, {
        maxTerms: MAX_CHIRP3_ADAPTATION_PHRASES,
        maxLength: MAX_CHIRP3_PHRASE_CHARS
      }),
      interimResults: true,
      endpointingSensitivity: this.endpointingSensitivity
    };

    let stream: GoogleSttV2Stream;
    try {
      stream = await this.streamFactory(request);
    } catch (error) {
      const reason = `Connection setup failed: ${toErrorMessage(error)}`;
      this.failed = true;
      this.emitStatus({ state: "degraded", reason });
      throw new Error(reason);
    }
    if (this.stopping) {
      try {
        stream.close();
      } catch {
        // Ignore transport errors during shutdown.
      }
      throw new Error("GoogleCloudSttV2AsrProvider stopped before start completed");
    }
    this.stream = stream;
    stream.onResponse((response) => {
      if (this.stream === stream) {
        this.handleResponse(response);
      }
    });
    stream.onError((error) => {
      if (this.stream === stream) {
        this.handleFailure(`Google Cloud STT V2 stream error: ${toErrorMessage(error)}`);
      }
    });
    this.listening = true;
    this.emitStatus({ state: "listening" });
  }

  async stop(): Promise<void> {
    this.stopping = true;
    const stream = this.stream;
    this.stream = undefined;
    if (stream !== undefined) {
      try {
        stream.close();
      } catch {
        // Ignore transport errors during shutdown.
      }
    }
    this.listening = false;
    this.currentSegmentId = undefined;
    this.emitStatus({ state: "stopped" });
  }

  pushAudioChunk(chunk: Int16Array): void {
    if (!this.listening || this.stream === undefined) {
      throw new Error("GoogleCloudSttV2AsrProvider is not listening");
    }
    if (chunk.length === 0) {
      return;
    }
    const bytes = pcm16ToBytes(chunk);
    const stream = this.stream;
    try {
      for (
        let offset = 0;
        offset < bytes.length;
        offset += MAX_GOOGLE_STT_V2_AUDIO_REQUEST_BYTES
      ) {
        const end = Math.min(bytes.length, offset + MAX_GOOGLE_STT_V2_AUDIO_REQUEST_BYTES);
        stream.writeAudio(bytes.subarray(offset, end));
      }
    } catch (error) {
      this.handleFailure(`Google Cloud STT V2 audio send failed: ${toErrorMessage(error)}`);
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

  getStartOptions(): AsrStartOptions | undefined {
    if (this.startOptions === undefined) {
      return undefined;
    }
    return {
      domainContext: this.startOptions.domainContext,
      glossaryBias: [...this.startOptions.glossaryBias],
      languageHint: this.resolvedLanguageHint
    };
  }

  private handleResponse(response: unknown): void {
    for (const result of extractResults(response)) {
      if (this.currentSegmentId === undefined) {
        this.segmentCounter += 1;
        this.currentSegmentId = `${this.segmentIdPrefix}_${String(this.segmentCounter).padStart(3, "0")}`;
      }
      const language =
        result.languageCode ??
        (this.resolvedLanguageHint === "es" || this.resolvedLanguageHint === "en"
          ? this.resolvedLanguageHint
          : "und");
      const frame: TranscriptUpdateEvent = {
        type: "TRANSCRIPT_UPDATE",
        segment_id: this.currentSegmentId,
        text: result.transcript,
        is_final: result.isFinal,
        language
      };
      for (const listener of [...this.transcriptListeners]) {
        listener(frame);
      }
      if (result.isFinal) {
        this.currentSegmentId = undefined;
      }
    }
  }

  private handleFailure(reason: string): void {
    if (this.stopping) {
      return;
    }
    this.failed = true;
    this.listening = false;
    const stream = this.stream;
    this.stream = undefined;
    if (stream !== undefined) {
      try {
        stream.close();
      } catch {
        // Ignore transport errors while reporting degradation.
      }
    }
    this.emitStatus({ state: "degraded", reason });
  }

  private emitStatus(status: AsrProviderStatus): void {
    for (const listener of [...this.statusListeners]) {
      listener(status);
    }
  }
}
