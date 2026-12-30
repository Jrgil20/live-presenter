import type { Whitelist } from "@live-presenter/contracts";
import { BLACKLIST_MS } from "./session";
import type { Blacklist, ConfirmedView, StageMessage, ViewSnapshot } from "../types";

const CHANNEL = "live-presenter:stage";
const templateKey = (presentationId: string) => `live-presenter:template:${presentationId}`;
const storageKey = (presentationId: string) => `live-presenter:view:${presentationId}`;

export interface HudChannel {
  publishView(view: ConfirmedView): void;
  publishPulse(level: number): void;
  publishTemplate(id: string): void;
  close(): void;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

function parseSnapshot(raw: unknown, whitelist: Whitelist): ViewSnapshot | null {
  if (!isRecord(raw)) return null;
  const { nodeId, stepIndex, qaId } = raw;
  if (typeof nodeId !== "string" || typeof stepIndex !== "number" || !whitelist.hasStep(nodeId, stepIndex)) return null;
  if (qaId !== null && (typeof qaId !== "string" || !whitelist.hasQaCard(qaId))) return null;
  return { nodeId, stepIndex, qaId };
}

/** Untrusted input: rebuilds the view field by field and checks every target against the manifest. */
function parseView(raw: unknown, whitelist: Whitelist): ConfirmedView | null {
  const snapshot = parseSnapshot(raw, whitelist);
  if (!snapshot || !isRecord(raw)) return null;
  const { stateVersion, pinned, undoNodeId } = raw;
  if (typeof stateVersion !== "number" || !Number.isFinite(stateVersion)) return null;
  if (undoNodeId !== null && (typeof undoNodeId !== "string" || !whitelist.hasNode(undoNodeId))) return null;
  if (typeof pinned !== "boolean") return null;
  return { ...snapshot, stateVersion, pinned, undoNodeId };
}

/** Answers `request_view` with the last template and view. Sends nothing while another HUD drives the stage. */
export function openHudChannel(drivesStage: () => boolean = () => true): HudChannel {
  const channel = new BroadcastChannel(CHANNEL);
  let last: ConfirmedView | null = null;
  let templateId: string | null = null;
  const send = (message: StageMessage) => {
    if (drivesStage()) channel.postMessage(message);
  };

  channel.onmessage = (e: MessageEvent<unknown>) => {
    if (!isRecord(e.data) || e.data.kind !== "request_view") return;
    // Template first, so the stage never paints the view with another look.
    if (templateId) send({ kind: "template", id: templateId });
    if (last) send({ kind: "view", view: last });
  };
  return {
    publishView(view) {
      last = view;
      send({ kind: "view", view });
    },
    publishPulse: (level) => send({ kind: "pulse", level: clamp01(level) }),
    publishTemplate(id) {
      templateId = id;
      send({ kind: "template", id });
    },
    close: () => channel.close()
  };
}

/** Requests the view on open. Ignores malformed, unknown-target and older views. Returns a close function. */
export function openStageChannel(
  whitelist: Whitelist,
  handlers: { onView(view: ConfirmedView): void; onPulse(level: number): void; onTemplate(id: string): void }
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
    } else if (data.kind === "template" && typeof data.id === "string") {
      handlers.onTemplate(data.id);
    }
  };
  channel.postMessage({ kind: "request_view" } satisfies StageMessage);
  return () => channel.close();
}

/** sessionStorage, so a HUD reload keeps the confirmed view, its undo history and the undo block. One entry, so they always match. Never throws. */
export function saveView(
  presentationId: string,
  view: ConfirmedView,
  history: ViewSnapshot[] = [],
  blacklist: Blacklist | null = null
): void {
  try {
    sessionStorage.setItem(storageKey(presentationId), JSON.stringify({ ...view, history, blacklist }));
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

/** All or nothing: undo promises the exact previous view, so a gap would be worse than an empty history. */
export function loadHistory(presentationId: string, whitelist: Whitelist): ViewSnapshot[] {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(storageKey(presentationId)) ?? "null");
    if (!isRecord(saved) || !Array.isArray(saved.history)) return [];
    const history: ViewSnapshot[] = [];
    for (const raw of saved.history as unknown[]) {
      const snapshot = parseSnapshot(raw, whitelist);
      if (!snapshot) return [];
      history.push(snapshot);
    }
    return history;
  } catch {
    return [];
  }
}

/** Null once it has expired. One that ends later than any undo could set is not trusted: it would silence voice for a node. */
export function loadBlacklist(presentationId: string, whitelist: Whitelist, now: number): Blacklist | null {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(storageKey(presentationId)) ?? "null");
    if (!isRecord(saved) || !isRecord(saved.blacklist)) return null;
    const { nodeId, until } = saved.blacklist;
    if (typeof nodeId !== "string" || !whitelist.hasNode(nodeId)) return null;
    if (typeof until !== "number" || !(until > now && until <= now + BLACKLIST_MS)) return null;
    return { nodeId, until };
  } catch {
    return null;
  }
}

/** localStorage: the chosen look outlives the session. Never throws. */
export function saveTemplateId(presentationId: string, id: string): void {
  try {
    localStorage.setItem(templateKey(presentationId), id);
  } catch {
    // The choice still applies until the HUD closes.
  }
}

export function loadTemplateId(presentationId: string): string | null {
  try {
    return localStorage.getItem(templateKey(presentationId));
  } catch {
    return null;
  }
}
