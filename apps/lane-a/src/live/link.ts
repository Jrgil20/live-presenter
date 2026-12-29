import type { ActiveStateSyncEvent, StateTransitionEvent, WsEvent } from "@live-presenter/contracts";
import type { LinkStatus } from "../types";
import { parseFrame } from "./inbound";

export interface LaneBLink {
  /** Offline: keeps only the newest state and sends it on reconnect. */
  send(event: ActiveStateSyncEvent): void;
  /** Sends an executed transition for `/trace` while online; not replayed on reconnect. */
  sendTrace(event: StateTransitionEvent): void;
  close(): void;
}

const BASE_DELAY_MS = 500;
const MAX_DELAY_MS = 8000;
const OPEN = 1;

/** Reconnects with capped backoff. `maySend` is asked before every frame, the one after a reconnect included. Never throws. */
export function openLaneBLink(
  url: string,
  handlers: { onEvent(event: WsEvent): void; onStatus(status: LinkStatus): void },
  maySend: () => boolean = () => true
): LaneBLink {
  let socket: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  let closed = false;
  let status: LinkStatus | null = null;
  // Kept across reconnects: the router may have restarted, so it always needs the newest state.
  let latest: ActiveStateSyncEvent | null = null;

  const setStatus = (next: LinkStatus) => {
    if (closed || next === status) return;
    status = next;
    handlers.onStatus(next);
  };

  const push = (ws: WebSocket) => {
    if (!latest || !maySend()) return;
    try {
      ws.send(JSON.stringify(latest));
    } catch {
      // The close event follows and the next open resends.
    }
  };

  const retryLater = () => {
    setStatus("offline");
    timer = setTimeout(connect, Math.min(BASE_DELAY_MS * 2 ** failures, MAX_DELAY_MS));
    failures += 1;
  };

  const lost = (ws: WebSocket) => {
    if (closed || ws !== socket) return;
    socket = null;
    retryLater();
  };

  function connect() {
    setStatus("connecting");
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      retryLater();
      return;
    }
    socket = ws;
    ws.onopen = () => {
      if (closed || ws !== socket) return;
      failures = 0;
      setStatus("online");
      push(ws);
    };
    ws.onmessage = (e) => {
      if (closed || ws !== socket) return;
      const event = parseFrame(e.data);
      if (event) handlers.onEvent(event);
    };
    ws.onclose = () => lost(ws);
    ws.onerror = () => lost(ws);
  }

  connect();

  return {
    send(event) {
      if (closed) return;
      latest = event;
      if (socket && socket.readyState === OPEN) push(socket);
    },
    sendTrace(event) {
      if (closed || !maySend() || !socket || socket.readyState !== OPEN) return;
      try {
        socket.send(JSON.stringify(event));
      } catch {
        // Trace is best-effort; state sync remains authoritative.
      }
    },
    close() {
      closed = true;
      clearTimeout(timer);
      const ws = socket;
      socket = null;
      try {
        ws?.close();
      } catch {
        // Already closing.
      }
    }
  };
}
