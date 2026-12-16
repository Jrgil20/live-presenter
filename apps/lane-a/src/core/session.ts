import type { ActiveStateSyncEvent, Whitelist } from "../contracts";
import type { ApplyResult, ConfirmedView, Intent, Session } from "../types";

export const TRANSITION_MS = 450;
export const COOLDOWN_MS = 1_200;
export const BLACKLIST_MS = 9_000;

/** `restored` is a saved view that already passed validation. */
export function createSession(_firstNodeId: string, _now: number, _restored?: ConfirmedView | null): Session {
  throw new Error("not implemented");
}

export function applyIntent(_session: Session, _intent: Intent, _whitelist: Whitelist, _now: number): ApplyResult {
  throw new Error("not implemented");
}

export function toActiveStateSync(_view: ConfirmedView): ActiveStateSyncEvent {
  throw new Error("not implemented");
}
