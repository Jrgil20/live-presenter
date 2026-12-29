import type { HudControl } from "../types";

/** Separate from the stage channel: the stage never hears about HUD windows. */
const CHANNEL = "live-presenter:hud";
/** Whoever holds it drives the stage and Lane B. */
const STAGE_LOCK = "live-presenter:stage-control";
const lockName = (id: string) => `live-presenter:hud:${id}`;

/** A reload frees the stage a moment after, or before, the new page asks for it. Neither side may misread that. */
export const HANDOVER_MS = 500;

export interface HudPresence {
  /** Takes the stage from whichever HUD drives it. */
  claim(): void;
  close(): void;
}

interface PresenceMessage {
  /** `hello` asks the others to answer with `here`. */
  kind: "hello" | "here";
  id: string;
  driving: boolean;
}

function parse(raw: unknown): PresenceMessage | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { kind, id, driving } = raw as Record<string, unknown>;
  if ((kind !== "hello" && kind !== "here") || typeof id !== "string" || typeof driving !== "boolean") return null;
  return { kind, id, driving };
}

/**
 * Decides which HUD window of this browser drives the stage. One Web Lock stands for the stage, so two can never drive at
 * once: a new HUD gets it only if it is free, and only `claim` takes it from another. The browser frees it when the window
 * closes, reloads or crashes, so there is no heartbeat for a background tab to miss.
 * Starts as `checking`; `onChange` reports every change after that, always asynchronously when there are locks.
 */
export function openHudPresence(onChange: (control: HudControl) => void): HudPresence {
  // Approval already needs a secure context, where Web Locks exist. Without them the talk just runs with no warning.
  if (!navigator.locks) {
    onChange("sole");
    return { claim() {}, close() {} };
  }

  const id = crypto.randomUUID();
  const channel = new BroadcastChannel(CHANNEL);
  const others = new Set<string>();
  const closing = new AbortController();
  const closed = new Promise<void>((resolve) => closing.signal.addEventListener("abort", () => resolve()));
  let control: HudControl = "checking";
  let driving = false;
  let vacant = false;
  let settled = false;
  let ready = false;
  let watching = false;
  let attempt = 0;

  const say = (kind: PresenceMessage["kind"]) => {
    if (ready && !closing.signal.aborted) channel.postMessage({ kind, id, driving } satisfies PresenceMessage);
  };
  const update = () => {
    if (!settled || closing.signal.aborted) return;
    const next: HudControl = driving ? (others.size > 0 ? "shared" : "sole") : vacant ? "vacant" : "passive";
    if (next === control) return;
    control = next;
    onChange(next);
  };

  /** Holds the stage until this window closes or another one claims it. */
  const drive = (options: LockOptions) => {
    const mine = ++attempt;
    navigator.locks
      .request(STAGE_LOCK, options, () => {
        if (closing.signal.aborted) return;
        settled = true;
        driving = true;
        vacant = false;
        say("here");
        update();
        return closed;
      })
      .catch(() => {
        // Not granted in time, or taken by another HUD. An older attempt says nothing about the current one.
        if (closing.signal.aborted || mine !== attempt) return;
        settled = true;
        driving = false;
        update();
        void watch();
      });
  };

  /** Finds out when nobody drives. Never takes the stage: only the speaker decides that (R-UI-01). */
  const watch = async () => {
    if (watching) return;
    watching = true;
    try {
      while (!driving && !vacant) {
        // Shared, so passive HUDs do not wait for each other. Granted once the driving HUD is gone.
        await navigator.locks.request(STAGE_LOCK, { mode: "shared", signal: closing.signal }, () => {});
        await new Promise((resolve) => setTimeout(resolve, HANDOVER_MS));
        if (closing.signal.aborted) return;
        // Set while holding the lock, so a HUD that takes the stage right after is heard after this.
        await navigator.locks.request(STAGE_LOCK, { mode: "shared", ifAvailable: true }, (lock) => {
          vacant = lock !== null && !driving;
        });
        update();
      }
    } catch {
      // Closed while waiting.
    } finally {
      watching = false;
    }
  };

  channel.onmessage = (e: MessageEvent<unknown>) => {
    const message = parse(e.data);
    if (!message) return;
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
    if (message.driving && vacant) {
      vacant = false;
      void watch();
    }
    update();
  };

  // Speaks only once it holds its lock, or the others would take it for a closed window.
  navigator.locks
    .request(lockName(id), () => {
      if (closing.signal.aborted) return;
      ready = true;
      say("hello");
      return closed;
    })
    .catch(() => {});

  const patience = new AbortController();
  const handover = setTimeout(() => patience.abort(), HANDOVER_MS);
  drive({ signal: patience.signal });

  return {
    claim() {
      if (!driving) drive({ steal: true });
    },
    close() {
      clearTimeout(handover);
      closing.abort();
      patience.abort();
      channel.close();
    }
  };
}
