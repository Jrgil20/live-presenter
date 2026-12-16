import type { ActiveStateSyncEvent, WsEvent } from "../contracts";
import type { LinkStatus } from "../types";

export interface LaneBLink {
  /** Offline: keeps only the newest state and sends it on reconnect. */
  send(event: ActiveStateSyncEvent): void;
  close(): void;
}

/** Reconnects with capped backoff. Never throws. */
export function openLaneBLink(
  _url: string,
  _handlers: { onEvent(event: WsEvent): void; onStatus(status: LinkStatus): void }
): LaneBLink {
  throw new Error("not implemented");
}
