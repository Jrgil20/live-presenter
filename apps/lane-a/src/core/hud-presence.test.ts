import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { HudControl } from "../types";
import { HANDOVER_MS, openHudPresence } from "./hud-presence";

type Mode = "exclusive" | "shared";
interface FakeRequest {
  mode: Mode;
  run(lock: object | null): unknown;
  resolve(value: unknown): void;
  reject(reason: unknown): void;
}

/** Locks by name, as the browser keeps them across windows: queue, shared mode, `ifAvailable`, `signal` and `steal`. jsdom has none. */
function fakeLocks() {
  const states = new Map<string, { held: Set<FakeRequest>; queue: FakeRequest[] }>();
  const aborted = () => new DOMException("aborted", "AbortError");
  return {
    request(name: string, ...rest: unknown[]) {
      const run = rest.at(-1) as FakeRequest["run"];
      const options = (rest.length > 1 ? rest[0] : {}) as LockOptions;
      const state = states.get(name) ?? { held: new Set<FakeRequest>(), queue: [] };
      states.set(name, state);
      const free = (mode: Mode) => state.held.size === 0 || (mode === "shared" && [...state.held].every((h) => h.mode === "shared"));
      const grant = (request: FakeRequest) => {
        state.held.add(request);
        void Promise.resolve()
          .then(() => request.run({}))
          .then(request.resolve, request.reject)
          .finally(() => {
            if (state.held.delete(request)) serve();
          });
      };
      const serve = () => {
        while (state.queue[0] && free(state.queue[0].mode)) grant(state.queue.shift()!);
      };
      return new Promise((resolve, reject) => {
        const request: FakeRequest = { mode: options.mode ?? "exclusive", run, resolve, reject };
        if (options.signal?.aborted) return reject(aborted());
        if (options.steal) {
          for (const holder of state.held) holder.reject(aborted());
          state.held.clear();
          return grant(request);
        }
        if (options.ifAvailable) {
          if (state.queue.length === 0 && free(request.mode)) return grant(request);
          return void Promise.resolve().then(() => run(null)).then(resolve, reject);
        }
        options.signal?.addEventListener("abort", () => {
          const at = state.queue.indexOf(request);
          if (at < 0) return;
          state.queue.splice(at, 1);
          reject(aborted());
          serve();
        });
        state.queue.push(request);
        serve();
      });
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
});

const settle = () => new Promise((r) => setTimeout(r, HANDOVER_MS + 40));

function open() {
  const seen: HudControl[] = [];
  const presence = openHudPresence((control) => seen.push(control));
  closers.push(() => presence.close());
  return { ...presence, seen, now: () => seen.at(-1) ?? "checking" };
}

/** `a` drives the stage and `b` was opened later. */
async function openTwo() {
  const a = open();
  await tick();
  const b = open();
  await settle();
  return { a, b };
}

describe("HUD presence", () => {
  it("gives the stage to a single HUD at once", async () => {
    const a = open();
    expect(a.now()).toBe("checking");
    await tick();
    expect(a.seen).toEqual(["sole"]);
  });

  it("keeps the stage with the HUD that drives it when another one opens", async () => {
    const { a, b } = await openTwo();
    expect(a.seen).toEqual(["sole", "shared"]);
    expect(b.seen).toEqual(["passive"]);
  });

  it("moves the stage only when asked, and back again", async () => {
    const { a, b } = await openTwo();
    b.claim();
    await tick();
    expect([a.now(), b.now()]).toEqual(["passive", "shared"]);
    a.claim();
    await tick();
    expect([a.now(), b.now()]).toEqual(["shared", "passive"]);
  });

  it("keeps the stage through a repeated claim", async () => {
    const { a, b } = await openTwo();
    b.claim();
    b.claim();
    await settle();
    expect([a.now(), b.now()]).toEqual(["passive", "shared"]);
  });

  it("clears the warning when the passive window goes away", async () => {
    const { a, b } = await openTwo();
    b.close();
    await tick();
    expect(a.now()).toBe("sole");
  });

  it("says the stage is free when the driving window closes or crashes, and waits for the speaker (R-UI-01)", async () => {
    const { a, b } = await openTwo();
    a.close();
    await settle();
    expect(b.seen).toEqual(["passive", "vacant"]);
    b.claim();
    await tick();
    expect(b.now()).toBe("sole");
  });

  it("gives a free stage to a HUD opened later, and the waiting one hears about it", async () => {
    const { a, b } = await openTwo();
    a.close();
    await settle();
    const c = open();
    await tick();
    expect([b.now(), c.now()]).toEqual(["passive", "shared"]);
    c.close();
    await settle();
    expect(b.now()).toBe("vacant");
  });

  it("gives the stage back to the driving HUD after its reload, without a false alarm in the other", async () => {
    const { a, b } = await openTwo();
    a.close();
    const reloaded = open();
    await settle();
    expect(reloaded.now()).toBe("shared");
    expect(b.seen).toEqual(["passive"]);
  });

  it("drives after a reload even if the old page frees the stage late", async () => {
    const old = open();
    await tick();
    const reloaded = open();
    await new Promise((r) => setTimeout(r, HANDOVER_MS / 2));
    expect(reloaded.now()).toBe("checking");
    old.close();
    await tick();
    expect(reloaded.seen).toEqual(["sole"]);
  });

  it("picks one driver when both open at the same instant", async () => {
    const a = open();
    const b = open();
    await settle();
    expect([a.now(), b.now()].sort()).toEqual(["passive", "shared"]);
  });

  it("ignores malformed messages", async () => {
    const a = open();
    const raw = new BroadcastChannel("live-presenter:hud");
    closers.push(() => raw.close());
    for (const bad of [null, "x", {}, { kind: "hello" }, { kind: "hello", id: "x", driving: "yes" }, { kind: "bye", id: "x", driving: true }])
      raw.postMessage(bad);
    await tick();
    expect(a.seen).toEqual(["sole"]);
  });

  it("drives without a warning when there are no Web Locks", () => {
    Reflect.deleteProperty(navigator, "locks");
    const a = open();
    expect(() => a.claim()).not.toThrow();
    expect(a.seen).toEqual(["sole"]);
  });
});
