export interface AsrSocket {
  send(data: string | Uint8Array): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: string, listener: (event: unknown) => void): void;
}

export interface AsrSocketConnectOptions {
  readonly headers?: Readonly<Record<string, string>>;
  readonly protocols?: readonly string[];
}

export type AsrSocketFactory = (
  url: string,
  options: AsrSocketConnectOptions
) => AsrSocket;

/** Converts Int16 PCM samples to little-endian bytes for streaming transport. */
export function pcm16ToBytes(samples: Int16Array): Uint8Array {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let index = 0; index < samples.length; index += 1) {
    view.setInt16(index * 2, samples[index] ?? 0, true);
  }
  return bytes;
}

export function decodeSocketMessage(event: unknown): string | undefined {
  const data =
    typeof event === "object" && event !== null && "data" in event
      ? (event as { readonly data?: unknown }).data
      : event;
  if (typeof data === "string") {
    return data;
  }
  if (data instanceof Uint8Array) {
    return new TextDecoder().decode(data);
  }
  if (data instanceof ArrayBuffer) {
    return new TextDecoder().decode(new Uint8Array(data));
  }
  return undefined;
}

export function parseJsonRecord(text: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

/**
 * Browser/global WebSocket adapter. It cannot set request headers, so
 * header-authenticated Node usage should inject a socket factory backed by a
 * server-side WebSocket client or proxy.
 */
export function createGlobalWebSocketFactory(): AsrSocketFactory {
  return (url, options) => {
    if (typeof WebSocket === "undefined") {
      throw new Error("Global WebSocket is unavailable; inject an AsrSocketFactory");
    }
    const headers = options.headers ?? {};
    if (Object.keys(headers).length > 0) {
      throw new Error(
        "Global WebSocket cannot set request headers; inject an AsrSocketFactory or use token authentication"
      );
    }
    const protocols =
      options.protocols === undefined || options.protocols.length === 0
        ? undefined
        : [...options.protocols];
    const socket = protocols === undefined ? new WebSocket(url) : new WebSocket(url, protocols);
    return socket as unknown as AsrSocket;
  };
}

export function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

export function normalizeKeyterms(
  terms: readonly string[],
  options: { readonly maxTerms: number; readonly maxLength?: number }
): string[] {
  const normalized: string[] = [];
  const seen = new Set<string>();
  for (const raw of terms) {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      continue;
    }
    const term = options.maxLength === undefined ? trimmed : trimmed.slice(0, options.maxLength);
    const key = term.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    normalized.push(term);
    if (normalized.length >= options.maxTerms) {
      break;
    }
  }
  return normalized;
}
