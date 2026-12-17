import type { Whitelist } from "../contracts";
import type { ConfirmedView, StageMessage } from "../types";

const CHANNEL = "live-presenter:stage";
const storageKey = (presentationId: string) => `live-presenter:view:${presentationId}`;

export interface HudChannel {
  publishView(view: ConfirmedView): void;
  publishPulse(level: number): void;
  close(): void;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** Untrusted input: rebuilds the view field by field and checks every target against the manifest. */
function parseView(raw: unknown, whitelist: Whitelist): ConfirmedView | null {
  if (!isRecord(raw)) return null;
  const { stateVersion, nodeId, stepIndex, qaId, pinned, undoNodeId } = raw;
  if (typeof stateVersion !== "number" || !Number.isFinite(stateVersion)) return null;
  if (typeof nodeId !== "string" || typeof stepIndex !== "number" || !whitelist.hasStep(nodeId, stepIndex)) return null;
  if (qaId !== null && (typeof qaId !== "string" || !whitelist.hasQaCard(qaId))) return null;
  if (undoNodeId !== null && (typeof undoNodeId !== "string" || !whitelist.hasNode(undoNodeId))) return null;
  if (typeof pinned !== "boolean") return null;
  return { stateVersion, nodeId, stepIndex, qaId, pinned, undoNodeId };
}

/** Answers `request_view` with the last published view. */
export function openHudChannel(): HudChannel {
  const channel = new BroadcastChannel(CHANNEL);
  let last: ConfirmedView | null = null;
  const send = (message: StageMessage) => channel.postMessage(message);

  channel.onmessage = (e: MessageEvent<unknown>) => {
    if (isRecord(e.data) && e.data.kind === "request_view" && last) send({ kind: "view", view: last });
  };
  return {
    publishView(view) {
      last = view;
      send({ kind: "view", view });
    },
    publishPulse: (level) => send({ kind: "pulse", level: clamp01(level) }),
    close: () => channel.close()
  };
}

/** Requests the view on open. Ignores malformed, unknown-target and older views. Returns a close function. */
export function openStageChannel(
  whitelist: Whitelist,
  handlers: { onView(view: ConfirmedView): void; onPulse(level: number): void }
): () => void {
  const channel = new BroadcastChannel(CHANNEL);
  let lastVersion = -Infinity;

  channel.onmessage = (e: MessageEvent<unknown>) => {
    const data = e.data;
    if (!isRecord(data)) return;
    if (data.kind === "view") {
      const view = parseView(data.view, whitelist);
      // Equal is accepted: it is the reply to request_view.
      if (!view || view.stateVersion < lastVersion) return;
      lastVersion = view.stateVersion;
      handlers.onView(view);
    } else if (data.kind === "pulse" && typeof data.level === "number" && Number.isFinite(data.level)) {
      handlers.onPulse(clamp01(data.level));
    }
  };
  channel.postMessage({ kind: "request_view" } satisfies StageMessage);
  return () => channel.close();
}

/** sessionStorage, so a HUD reload keeps the confirmed view. Never throws. */
export function saveView(presentationId: string, view: ConfirmedView): void {
  try {
    sessionStorage.setItem(storageKey(presentationId), JSON.stringify(view));
  } catch {
    // Storage is a convenience; the live view does not depend on it.
  }
}

export function loadView(presentationId: string, whitelist: Whitelist): ConfirmedView | null {
  try {
    const text = sessionStorage.getItem(storageKey(presentationId));
    return text === null ? null : parseView(JSON.parse(text), whitelist);
  } catch {
    return null;
  }
}
