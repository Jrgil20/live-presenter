import type { TranscriptUpdateEvent } from "../contracts/events.js";
import type { ManifestMeta } from "../contracts/manifest.js";

export type AsrLanguageHint = "es" | "en" | "auto";

export const DEFAULT_ASR_LANGUAGE_HINT: AsrLanguageHint = "auto";

export type TranscriptListener = (frame: TranscriptUpdateEvent) => void;

export interface AsrStartOptions {
  domainContext: string;
  glossaryBias: readonly string[];
  languageHint?: AsrLanguageHint;
}

export interface ResolvedAsrStartOptions {
  readonly domainContext: string;
  readonly glossaryBias: readonly string[];
  readonly languageHint: AsrLanguageHint;
}

export type AsrProviderState = "connecting" | "listening" | "degraded" | "stopped";

export interface AsrProviderStatus {
  readonly state: AsrProviderState;
  readonly reason?: string;
}

export type AsrStatusListener = (status: AsrProviderStatus) => void;

export interface AsrBiasUpdate {
  readonly domainContext?: string;
  readonly glossaryBias?: readonly string[];
}

export interface AsrProvider {
  start(options: AsrStartOptions): Promise<void>;
  stop(): Promise<void>;
  pushAudioChunk(chunk: Int16Array): void;
  onTranscript(listener: TranscriptListener): () => void;
  onStatus(listener: AsrStatusListener): () => void;
  updateBias?(update: AsrBiasUpdate): void;
}

/**
 * Maps manifest contract fields (`domain_context`, `glossary_bias`) into the
 * provider-facing start options. Language is never forced to Spanish; callers
 * opt into "es" or "en" explicitly and default to multilingual "auto".
 */
export function createAsrStartOptionsFromManifest(
  meta: Pick<ManifestMeta, "domain_context" | "glossary_bias">,
  languageHint: AsrLanguageHint = DEFAULT_ASR_LANGUAGE_HINT
): AsrStartOptions {
  return {
    domainContext: meta.domain_context,
    glossaryBias: [...meta.glossary_bias],
    languageHint
  };
}
