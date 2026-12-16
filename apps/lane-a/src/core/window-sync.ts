import type { Whitelist } from "../contracts";
import type { ConfirmedView } from "../types";

export interface HudChannel {
  publishView(view: ConfirmedView): void;
  publishPulse(level: number): void;
  close(): void;
}

/** Answers `request_view` with the last published view. */
export function openHudChannel(): HudChannel {
  throw new Error("not implemented");
}

/** Requests the view on open. Ignores malformed, unknown-target and older views. Returns a close function. */
export function openStageChannel(
  _whitelist: Whitelist,
  _handlers: { onView(view: ConfirmedView): void; onPulse(level: number): void }
): () => void {
  throw new Error("not implemented");
}

/** sessionStorage, so a HUD reload keeps the confirmed view. Never throws. */
export function saveView(_presentationId: string, _view: ConfirmedView): void {
  throw new Error("not implemented");
}

export function loadView(_presentationId: string, _whitelist: Whitelist): ConfirmedView | null {
  throw new Error("not implemented");
}
