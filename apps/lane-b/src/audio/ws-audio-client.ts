import {
  createGlobalWebSocketFactory,
  decodeSocketMessage,
  parseJsonRecord,
  pcm16ToBytes,
  toErrorMessage,
  type AsrSocket,
  type AsrSocketFactory
} from "../asr/streaming-transport.js";
import type {
  ActiveStateSyncEvent,
  ManualOverrideEvent,
  StateTransitionEvent,
  WsEvent
} from "@live-presenter/contracts";
import { PCM_CHANNEL_COUNT, PCM_SAMPLE_RATE_HZ } from "./pcm.js";
import type { AudioCaptureChannel } from "./streams.js";

export const DEFAULT_LANE_B_WS_BASE_URL = "ws://127.0.0.1:8787" as const;
export const WS_AUDIO_ENDPOINT_SESSION = "/ws/session" as const;
export const WS_AUDIO_ENDPOINT_ASR_PROXY = "/ws/asr-proxy" as const;

export type WsAudioEndpointPath =
  | typeof WS_AUDIO_ENDPOINT_SESSION
  | typeof WS_AUDIO_ENDPOINT_ASR_PROXY;

export type WsClientOutboundEvent =
  | ActiveStateSyncEvent
  | ManualOverrideEvent
  | StateTransitionEvent;

export type WsEventListener = (event: WsEvent) => void;

export interface WsAudioClientOptions {
  readonly channel: AudioCaptureChannel;
  readonly endpoint?: WsAudioEndpointPath;
  readonly baseUrl?: string;
  readonly socketFactory?: AsrSocketFactory;
}

type ConnectionState = "idle" | "connecting" | "open" | "closed";

const KNOWN_WS_EVENT_TYPES: ReadonlySet<string> = new Set<WsEvent["type"]>([
  "LISTENING",
  "TRANSCRIPT_UPDATE",
  "ANTICIPATING",
  "GOTO_NODE",
  "REVEAL_STEP",
  "SHOW_QA_CARD",
  "PIN_NODE",
  "FORCE_GOTO",
  "DISMISS_QA",
  "UNDO_LAST_TRANSITION",
  "ACTIVE_STATE_SYNC"
]);

function isWsEventRecord(record: Record<string, unknown>): boolean {
  return typeof record.type === "string" && KNOWN_WS_EVENT_TYPES.has(record.type);
}

function buildWsAudioUrl(
  baseUrl: string,
  endpoint: WsAudioEndpointPath,
  channel: AudioCaptureChannel
): string {
  const trimmedBase = baseUrl.replace(/\/+$/, "");
  const roleQuery = channel.role === "mic_qa" ? "?role=mic_qa" : "";
  return `${trimmedBase}${endpoint}${roleQuery}`;
}

function errorEventMessage(event: unknown): string {
  if (typeof event === "object" && event !== null) {
    if ("message" in event && typeof event.message === "string" && event.message.length > 0) {
      return event.message;
    }
    if ("error" in event && event.error instanceof Error) {
      return event.error.message;
    }
  }
  return "WebSocket connection error";
}

/**
 * Browser-friendly WebSocket audio client that connects a role-isolated
 * `AudioCaptureChannel` (`mic_presenter` or push-to-talk `mic_qa`) to the
 * localhost Lane B server `/ws/session` or `/ws/asr-proxy` endpoint.
 *
 * - Sends every `Pcm16Frame` as little-endian PCM16 bytes (`pcm16ToBytes`).
 * - Sends contract control events as JSON text.
 * - Exposes typed `WsEvent` callbacks for server messages.
 * - Accepts an injectable `AsrSocketFactory` so tests never require a browser.
 */
export class WsAudioClient {
  readonly channel: AudioCaptureChannel;
  readonly endpoint: WsAudioEndpointPath;
  readonly url: string;

  private readonly socketFactory: AsrSocketFactory;
  private readonly eventListeners = new Set<WsEventListener>();
  private state: ConnectionState = "idle";
  private socket: AsrSocket | undefined;
  private unsubscribeFrames: (() => void) | undefined;

  constructor(options: WsAudioClientOptions) {
    this.channel = options.channel;
    this.endpoint = options.endpoint ?? WS_AUDIO_ENDPOINT_SESSION;
    if (this.endpoint !== WS_AUDIO_ENDPOINT_SESSION && this.endpoint !== WS_AUDIO_ENDPOINT_ASR_PROXY) {
      throw new Error(`Unsupported Lane B WebSocket endpoint: ${String(this.endpoint)}`);
    }
    this.url = buildWsAudioUrl(
      options.baseUrl ?? DEFAULT_LANE_B_WS_BASE_URL,
      this.endpoint,
      this.channel
    );
    this.socketFactory = options.socketFactory ?? createGlobalWebSocketFactory();
  }

  get isOpen(): boolean {
    return this.state === "open";
  }

  connect(): Promise<void> {
    if (this.state === "connecting" || this.state === "open") {
      return Promise.reject(new Error("WsAudioClient is already connected or connecting"));
    }

    this.detachFrameListener();
    this.state = "connecting";

    let socket: AsrSocket;
    try {
      socket = this.socketFactory(this.url, {});
    } catch (error) {
      this.state = "closed";
      return Promise.reject(new Error(`Failed to create WebSocket: ${toErrorMessage(error)}`));
    }
    this.socket = socket;

    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const isCurrent = (): boolean => this.socket === socket;

      socket.addEventListener("open", () => {
        if (!isCurrent() || this.state !== "connecting") {
          return;
        }
        this.state = "open";
        this.unsubscribeFrames = this.channel.onFrame((frame) => {
          if (!isCurrent() || this.state !== "open") {
            return;
          }
          if (frame.role !== this.channel.role) {
            throw new Error(
              `Role isolation violation: expected ${this.channel.role}, got ${frame.role} (R-AU-01/R-AU-02)`
            );
          }
          if (frame.sampleRate !== PCM_SAMPLE_RATE_HZ || frame.channels !== PCM_CHANNEL_COUNT) {
            throw new Error("Audio frames must be PCM16 mono at 16 kHz");
          }
          socket.send(pcm16ToBytes(frame.samples));
        });
        if (!settled) {
          settled = true;
          resolve();
        }
      });

      socket.addEventListener("message", (event) => {
        if (!isCurrent()) {
          return;
        }
        this.handleMessage(event);
      });

      socket.addEventListener("error", (event) => {
        if (!isCurrent()) {
          return;
        }
        const message = errorEventMessage(event);
        this.markDisconnected(socket);
        if (!settled) {
          settled = true;
          reject(new Error(message));
        }
      });

      socket.addEventListener("close", () => {
        if (!isCurrent()) {
          return;
        }
        const wasConnecting = this.state === "connecting";
        this.markDisconnected(socket);
        if (!settled) {
          settled = true;
          reject(new Error("WebSocket closed before opening"));
        } else if (!wasConnecting) {
          // Already open: listeners stay usable for explicit reconnect/close.
          return;
        }
      });
    });
  }

  sendEvent(event: WsClientOutboundEvent): void {
    if (this.state !== "open" || this.socket === undefined) {
      throw new Error("WsAudioClient is not open");
    }
    this.socket.send(JSON.stringify(event));
  }

  onEvent(listener: WsEventListener): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  close(code = 1000, reason = ""): void {
    const socket = this.socket;
    this.state = "closed";
    this.socket = undefined;
    this.detachFrameListener();
    if (socket === undefined) {
      return;
    }
    try {
      socket.close(code, reason);
    } catch {
      // Ignore shutdown errors from an already-closed socket.
    }
  }

  private markDisconnected(socket: AsrSocket): void {
    if (this.socket !== socket) {
      return;
    }
    this.socket = undefined;
    this.state = "closed";
    this.detachFrameListener();
  }

  private detachFrameListener(): void {
    const unsubscribe = this.unsubscribeFrames;
    this.unsubscribeFrames = undefined;
    unsubscribe?.();
  }

  private handleMessage(event: unknown): void {
    const text = decodeSocketMessage(event);
    if (text === undefined) {
      return;
    }
    const record = parseJsonRecord(text);
    if (record === undefined || !isWsEventRecord(record)) {
      return;
    }
    const wsEvent = record as unknown as WsEvent;
    for (const listener of [...this.eventListeners]) {
      listener(wsEvent);
    }
  }
}
