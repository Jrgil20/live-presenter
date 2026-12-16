import type { TranscriptUpdateEvent } from "../contracts/events.js";

export type TranscriptListener = (frame: TranscriptUpdateEvent) => void;

export interface AsrStartOptions {
  domainContext: string;
  glossaryBias: readonly string[];
  languageHint?: "es" | "en" | "auto";
}

export interface AsrProvider {
  start(options: AsrStartOptions): Promise<void>;
  stop(): Promise<void>;
  pushAudioChunk(chunk: Int16Array): void;
  onTranscript(listener: TranscriptListener): () => void;
}
