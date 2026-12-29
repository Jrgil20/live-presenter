import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HudControl } from "../types";
import { openHudPresence } from "./hud-presence";

/** Exclusive locks by name, as the browser keeps them across windows. jsdom has none. */
function fakeLocks() {
  const tails = new Map<string, Promise<unknown>>();
  return {
    request(name: string, ...rest: unknown[]) {
      const run = rest.at(-1) as () => unknown;
      const next = (tails.get(name) ?? Promise.resolve()).then(run);
      tails.set(name, next.catch(() => {}));
      return next;
    }
  };
}

const tick = () => new Promise((r) => setTimeout(r, 20));
const closers: Array<() => void> = [];
beforeEach(() => {
  Object.defineProperty(navigator, "locks", { configurable: true, value: fakeLocks() });
});
afterEach(() => {
  closers.splice(0).forEach((c) => c());
  Reflect.deleteProperty(navigator, "locks");
  vi.restoreAllMocks();
});

function open() {
  const seen: HudControl[] = [];
  const presence = openHudPresence((control) => seen.push(control));
  closers.push(() => presence.close());
  return { ...presence, seen, now: () => seen.at(-1) ?? "sole" };
}

describe("HUD presence", () => {
  it("says nothing with a single HUD", async () => {
    const a = open();
    await tick();
    expect(a.seen).toEqual([]);
  });

  it("tells both windows, and the newest one drives the stage", async () => {
    const a = open();
    await tick();
    const b = open();
    await tick();
    expect(a.now()).toBe("displaced");
    expect(b.now()).toBe("shared");
  });

  it("gives the stage back when asked", async () => {
    const a = open();
    await tick();
    const b = open();
    await tick();
    a.claim();
    await tick();
    expect(a.now()).toBe("shared");
    expect(b.now()).toBe("displaced");
  });

  it("clears the warning when the other window goes away", async () => {
    const a = open();
    await tick();
    const b = open();
    await tick();
    a.close();
    await tick();
    expect(b.now()).toBe("sole");
  });

  it("waits for the speaker when the window that took the stage goes away, then works alone", async () => {
    const a = open();
    await tick();
    const b = open();
    await tick();
    b.close();
    await tick();
    expect(a.now()).toBe("displaced");
    a.claim();
    expect(a.now()).toBe("sole");
  });

  it("agrees on one winner when both open at the same instant", async () => {
    vi.spyOn(Date, "now").mockReturnValue(1_000);
    const a = open();
    const b = open();
    await tick();
    expect([a.now(), b.now()].sort()).toEqual(["displaced", "shared"]);
  });

  it("is not affected by its own reload", async () => {
    open().close();
    const again = open();
    await tick();
    expect(again.seen).toEqual([]);
  });

  it("ignores malformed messages", async () => {
    const a = open();
    const raw = new BroadcastChannel("live-presenter:hud");
    closers.push(() => raw.close());
    for (const bad of [null, "x", {}, { kind: "hello" }, { kind: "hello", id: "x", claimedAt: "9" }, { kind: "bye", id: "x", claimedAt: 9 }])
      raw.postMessage(bad);
    await tick();
    expect(a.seen).toEqual([]);
  });

  it("stays quiet without Web Locks", () => {
    Reflect.deleteProperty(navigator, "locks");
    const a = open();
    expect(() => a.claim()).not.toThrow();
    expect(a.seen).toEqual([]);
  });
});
