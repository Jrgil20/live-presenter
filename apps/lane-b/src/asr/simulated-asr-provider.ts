import type { TranscriptUpdateEvent } from "@live-presenter/contracts";
import {
  DEFAULT_ASR_LANGUAGE_HINT,
  type AsrLanguageHint,
  type AsrProvider,
  type AsrProviderStatus,
  type AsrStartOptions,
  type AsrStatusListener,
  type ResolvedAsrStartOptions,
  type TranscriptListener
} from "./asr-provider.js";

export interface SimulatedUtterance {
  readonly text: string;
  readonly language?: string;
  readonly partials?: readonly string[];
  readonly activePhrases?: readonly string[];
}

export interface SimulatedAsrProviderOptions {
  /** Number of pushed audio chunks needed before the next simulated frame. */
  readonly chunksPerEmission?: number;
  /** Prefix used for deterministic `segment_id` values (`seg_001`, ...). */
  readonly segmentIdPrefix?: string;
}

const SPANISH_STOPWORDS = new Set([
  "el", "la", "los", "las", "un", "una", "unos", "unas", "de", "del", "que", "y", "en",
  "con", "para", "por", "es", "son", "al", "se", "lo", "como", "mas", "pero", "sus", "este",
  "esta", "estos", "estas", "hola", "veamos", "siguiente", "punto", "volver", "atras",
  "numeros", "buenos", "dias", "bienvenidos", "vamos", "ahora", "tema", "problema",
  "arquitectura", "metricas", "latencia", "inventario", "cerrado", "router", "presentacion"
]);

const ENGLISH_STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "of", "to", "in", "on", "at", "for", "with", "from", "by",
  "is", "are", "was", "were", "be", "been", "it", "this", "that", "these", "those", "we",
  "you", "they", "hello", "welcome", "let", "look", "see", "next", "point", "back", "go",
  "how", "what", "why", "where", "when", "thanks", "today", "talk", "demo", "architecture",
  "latency", "problem"
]);

function normalizePhrase(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function inferLanguageTag(text: string): string {
  if (/[áéíóúñü¿¡]/iu.test(text)) {
    return "es";
  }
  const tokens = normalizePhrase(text).split(" ").filter((token) => token.length > 0);
  let spanish = 0;
  let english = 0;
  for (const token of tokens) {
    if (SPANISH_STOPWORDS.has(token)) {
      spanish += 1;
    }
    if (ENGLISH_STOPWORDS.has(token)) {
      english += 1;
    }
  }
  if (spanish > 0 && english > 0) {
    return "es-en";
  }
  if (spanish > 0) {
    return "es";
  }
  if (english > 0) {
    return "en";
  }
  return "und";
}

function resolveLanguage(utterance: SimulatedUtterance, hint: AsrLanguageHint): string {
  if (utterance.language !== undefined) {
    const language = utterance.language.trim();
    if (language.length < 2) {
      throw new Error("Simulated utterance language must be at least 2 characters");
    }
    return language;
  }
  if (hint === "es" || hint === "en") {
    return hint;
  }
  return inferLanguageTag(utterance.text);
}

function derivePartials(text: string): string[] {
  const words = text.trim().split(/\s+/).filter((word) => word.length > 0);
  if (words.length <= 1) {
    return [];
  }
  const partialWordCount = Math.max(1, Math.ceil(words.length / 2));
  const partial = words.slice(0, partialWordCount).join(" ");
  return partial === text ? [] : [partial];
}

function selectActivePhrases(
  text: string,
  phrases: readonly string[] | undefined
): string[] | undefined {
  if (phrases === undefined) {
    return undefined;
  }
  const normalizedText = normalizePhrase(text);
  const matched: string[] = [];
  for (const phrase of phrases) {
    const normalizedPhrase = normalizePhrase(phrase);
    if (
      normalizedPhrase.length > 0 &&
      normalizedText.length > 0 &&
      (normalizedPhrase.startsWith(normalizedText) || normalizedText.includes(normalizedPhrase))
    ) {
      matched.push(phrase);
    }
  }
  return matched;
}

function buildUtteranceFrames(
  utterance: SimulatedUtterance,
  index: number,
  prefix: string,
  hint: AsrLanguageHint
): TranscriptUpdateEvent[] {
  if (utterance.text.trim().length === 0) {
    throw new Error("Simulated utterance text must not be empty");
  }
  const segmentId = `${prefix}_${String(index + 1).padStart(3, "0")}`;
  const language = resolveLanguage(utterance, hint);
  const partials = utterance.partials === undefined ? derivePartials(utterance.text) : [...utterance.partials];
  const frames: TranscriptUpdateEvent[] = [];

  for (const partial of partials) {
    const activePhrases = selectActivePhrases(partial, utterance.activePhrases);
    frames.push({
      type: "TRANSCRIPT_UPDATE",
      segment_id: segmentId,
      text: partial,
      is_final: false,
      language,
      ...(activePhrases === undefined ? {} : { active_phrases: activePhrases })
    });
  }

  const activePhrases = selectActivePhrases(utterance.text, utterance.activePhrases);
  frames.push({
    type: "TRANSCRIPT_UPDATE",
    segment_id: segmentId,
    text: utterance.text,
    is_final: true,
    language,
    ...(activePhrases === undefined ? {} : { active_phrases: activePhrases })
  });
  return frames;
}

/**
 * Deterministic, offline ASR provider for tests and demos. Each scripted
 * utterance emits partial frames followed by a final frame sharing one
 * segment_id (D-02, R-UI-07).
 */
export class SimulatedAsrProvider implements AsrProvider {
  readonly audioInputMode = "vad-windows" as const;

  private readonly utterances: readonly SimulatedUtterance[];
  private readonly chunksPerEmission: number;
  private readonly segmentIdPrefix: string;
  private readonly listeners = new Set<TranscriptListener>();
  private readonly statusListeners = new Set<AsrStatusListener>();

  private started = false;
  private resolvedOptions: ResolvedAsrStartOptions | undefined;
  private plannedFrames: TranscriptUpdateEvent[] = [];
  private nextFrameIndex = 0;
  private chunksSinceEmission = 0;

  constructor(
    utterances: readonly SimulatedUtterance[],
    options: SimulatedAsrProviderOptions = {}
  ) {
    this.utterances = [...utterances];
    this.chunksPerEmission = options.chunksPerEmission ?? 1;
    if (!Number.isInteger(this.chunksPerEmission) || this.chunksPerEmission <= 0) {
      throw new RangeError("chunksPerEmission must be a positive integer");
    }
    this.segmentIdPrefix = options.segmentIdPrefix ?? "seg";
    if (this.segmentIdPrefix.length === 0) {
      throw new Error("segmentIdPrefix must not be empty");
    }
  }

  async start(options: AsrStartOptions): Promise<void> {
    const languageHint = options.languageHint ?? DEFAULT_ASR_LANGUAGE_HINT;
    if (languageHint !== "es" && languageHint !== "en" && languageHint !== "auto") {
      throw new Error(`Unsupported languageHint: ${String(languageHint)}`);
    }
    if (options.domainContext.length === 0) {
      throw new Error("domainContext must not be empty");
    }
    if (options.glossaryBias.some((term) => term.length === 0)) {
      throw new Error("glossaryBias terms must not be empty");
    }
    this.resolvedOptions = {
      domainContext: options.domainContext,
      glossaryBias: [...options.glossaryBias],
      languageHint
    };
    const frames: TranscriptUpdateEvent[] = [];
    for (let index = 0; index < this.utterances.length; index += 1) {
      const utterance = this.utterances[index];
      if (utterance !== undefined) {
        frames.push(
          ...buildUtteranceFrames(utterance, index, this.segmentIdPrefix, languageHint)
        );
      }
    }
    this.plannedFrames = frames;
    this.nextFrameIndex = 0;
    this.chunksSinceEmission = 0;
    this.started = true;
    this.emitStatus({ state: "listening" });
  }

  async stop(): Promise<void> {
    this.started = false;
    this.emitStatus({ state: "stopped" });
  }

  private emitStatus(status: AsrProviderStatus): void {
    for (const listener of [...this.statusListeners]) {
      listener(status);
    }
  }

  getStartOptions(): ResolvedAsrStartOptions | undefined {
    if (this.resolvedOptions === undefined) {
      return undefined;
    }
    return {
      domainContext: this.resolvedOptions.domainContext,
      glossaryBias: [...this.resolvedOptions.glossaryBias],
      languageHint: this.resolvedOptions.languageHint
    };
  }

  pushAudioChunk(chunk: Int16Array): void {
    if (!this.started) {
      throw new Error("SimulatedAsrProvider is not started");
    }
    if (chunk.length === 0 || this.nextFrameIndex >= this.plannedFrames.length) {
      return;
    }
    this.chunksSinceEmission += 1;
    if (this.chunksSinceEmission < this.chunksPerEmission) {
      return;
    }
    this.chunksSinceEmission = 0;
    const frame = this.plannedFrames[this.nextFrameIndex];
    this.nextFrameIndex += 1;
    if (frame === undefined) {
      return;
    }
    for (const listener of [...this.listeners]) {
      listener({
        ...frame,
        ...(frame.active_phrases === undefined
          ? {}
          : { active_phrases: [...frame.active_phrases] })
      });
    }
  }

  onTranscript(listener: TranscriptListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  onStatus(listener: AsrStatusListener): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }
}
