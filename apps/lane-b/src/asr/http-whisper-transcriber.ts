import { pcm16ToBytes } from "./streaming-transport.js";
import type {
  WhisperWindowRequest,
  WhisperWindowResponse,
  WhisperWindowTranscriber
} from "./local-whisper-asr-provider.js";

export const DEFAULT_HTTP_WHISPER_WORKER_URL = "http://127.0.0.1:8788/transcribe";

export type WhisperHttpFetchFn = (
  input: string | URL,
  init?: RequestInit
) => Promise<{
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}>;

export interface HttpWhisperWindowTranscriberOptions {
  readonly endpointUrl?: string;
  readonly fetchFn?: WhisperHttpFetchFn;
  readonly headers?: Readonly<Record<string, string>>;
}

const BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function bytesToBase64(bytes: Uint8Array): string {
  let output = "";
  for (let index = 0; index < bytes.length; index += 3) {
    const b0 = bytes[index] ?? 0;
    const b1 = index + 1 < bytes.length ? (bytes[index + 1] ?? 0) : undefined;
    const b2 = index + 2 < bytes.length ? (bytes[index + 2] ?? 0) : undefined;
    output += BASE64_ALPHABET.charAt(b0 >> 2);
    if (b1 === undefined) {
      output += `${BASE64_ALPHABET.charAt((b0 & 0x03) << 4)}==`;
      break;
    }
    output += BASE64_ALPHABET.charAt(((b0 & 0x03) << 4) | (b1 >> 4));
    if (b2 === undefined) {
      output += `${BASE64_ALPHABET.charAt((b1 & 0x0f) << 2)}=`;
      break;
    }
    output += BASE64_ALPHABET.charAt(((b1 & 0x0f) << 2) | (b2 >> 6));
    output += BASE64_ALPHABET.charAt(b2 & 0x3f);
  }
  return output;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * HTTP client for an external local Whisper / `faster-whisper` worker behind
 * `WhisperWindowTranscriber` (`D-06`). Sends one JSON `POST` per speech window
 * with PCM16 little-endian bytes as base64 plus `sampleRate`, `initialPrompt`,
 * `languageHint` and `isSegmentFinal`. Keeps Lane B free of native Python/GPU
 * dependencies; the worker URL and `fetchFn` are injectable for tests.
 */
export class HttpWhisperWindowTranscriber implements WhisperWindowTranscriber {
  private readonly endpointUrl: string;
  private readonly fetchFn: WhisperHttpFetchFn;
  private readonly headers: Readonly<Record<string, string>>;

  constructor(options: HttpWhisperWindowTranscriberOptions = {}) {
    const endpointUrl = options.endpointUrl ?? DEFAULT_HTTP_WHISPER_WORKER_URL;
    if (endpointUrl.trim().length === 0) {
      throw new Error("HttpWhisperWindowTranscriber endpointUrl must not be empty");
    }
    this.endpointUrl = endpointUrl;
    this.fetchFn = options.fetchFn ?? (globalThis.fetch as unknown as WhisperHttpFetchFn);
    this.headers = options.headers ?? {};
  }

  async transcribeWindow(request: WhisperWindowRequest): Promise<WhisperWindowResponse> {
    const response = await this.fetchFn(this.endpointUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...this.headers
      },
      body: JSON.stringify({
        pcm16Base64: bytesToBase64(pcm16ToBytes(request.samples)),
        sampleRate: request.sampleRate,
        initialPrompt: request.initialPrompt,
        languageHint: request.languageHint,
        isSegmentFinal: request.isSegmentFinal
      })
    });

    if (!response.ok) {
      throw new Error(`Whisper worker HTTP ${response.status}`);
    }

    const payload: unknown = await response.json();
    if (!isRecord(payload) || typeof payload.text !== "string") {
      throw new Error("Whisper worker response missing text");
    }
    if (payload.language !== undefined && typeof payload.language !== "string") {
      throw new Error("Whisper worker response language must be a string");
    }
    if (typeof payload.language === "string") {
      return { text: payload.text, language: payload.language };
    }
    return { text: payload.text };
  }
}
