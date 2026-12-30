import type { HudControl } from "../types";

/** Separate from the stage channel: the stage never hears about HUD windows. */
const CHANNEL = "live-presenter:hud";
const lockName = (id: string) => `live-presenter:hud:${id}`;

export interface HudPresence {
  /** Makes this HUD the one that drives the stage. */
  claim(): void;
  close(): void;
}

interface PresenceMessage {
  /** `hello` asks the others to answer with `here`. */
  kind: "hello" | "here";
  id: string;
  /** When this HUD opened or last claimed the stage. The newest one drives it. */
  claimedAt: number;
}

function parse(raw: unknown): PresenceMessage | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { kind, id, claimedAt } = raw as Record<string, unknown>;
  if ((kind !== "hello" && kind !== "here") || typeof id !== "string") return null;
  return typeof claimedAt === "number" && Number.isFinite(claimedAt) ? { kind, id, claimedAt } : null;
}

/**
 * Finds other HUD windows of this browser. Opening a HUD already takes the stage, because its view has a newer version;
 * this makes both windows aware of it. Each HUD holds a Web Lock that the browser frees when the window closes, reloads
 * or crashes, so there is no heartbeat for a background tab to miss.
 */
export function openHudPresence(onChange: (control: HudControl) => void): HudPresence {
  // Approval already needs a secure context, where Web Locks exist. Without them the talk just runs with no warning.
  if (!navigator.locks) return { claim() {}, close() {} };

  const id = crypto.randomUUID();
  const channel = new BroadcastChannel(CHANNEL);
  const others = new Set<string>();
  const closing = new AbortController();
  let claimedAt = Date.now();
  let newestRival = 0;
  let displaced = false;
  let ready = false;
  let control: HudControl = "sole";

  const say = (kind: PresenceMessage["kind"]) => {
    if (ready && !closing.signal.aborted) channel.postMessage({ kind, id, claimedAt } satisfies PresenceMessage);
  };
  const update = () => {
    const next: HudControl = displaced ? "displaced" : others.size > 0 ? "shared" : "sole";
    if (closing.signal.aborted || next === control) return;
    control = next;
    onChange(next);
  };

  channel.onmessage = (e: MessageEvent<unknown>) => {
    const message = parse(e.data);
    if (!message) return;
    newestRival = Math.max(newestRival, message.claimedAt);
    // Same instant: both sides must agree on one winner.
    if (message.claimedAt > claimedAt || (message.claimedAt === claimedAt && message.id > id)) displaced = true;
    if (!others.has(message.id)) {
      others.add(message.id);
      // Granted once that window is gone.
      navigator.locks
        .request(lockName(message.id), { signal: closing.signal }, () => {
          others.delete(message.id);
          update();
        })
        .catch(() => {});
    }
    if (message.kind === "hello") say("here");
    update();
  };

  // Speaks only once it holds its lock, or the others would take it for a closed window.
  navigator.locks
    .request(lockName(id), () => {
      if (closing.signal.aborted) return;
      ready = true;
      say("hello");
      return new Promise<void>((release) => closing.signal.addEventListener("abort", () => release()));
    })
    .catch(() => {});

  return {
    claim() {
      claimedAt = Math.max(Date.now(), newestRival + 1);
      displaced = false;
      say("here");
      update();
    },
    close() {
      closing.abort();
      channel.close();
    }
  };
}
