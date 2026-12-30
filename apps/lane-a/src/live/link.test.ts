import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ActiveStateSyncEvent, WsEvent } from "@live-presenter/contracts";
import type { LinkStatus } from "../types";
import { openLaneBLink } from "./link";

class FakeWS {
  static all: FakeWS[] = [];
  static throwNext = false;
  readyState = 0;
  sent: string[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    if (FakeWS.throwNext) throw new SyntaxError("bad url");
    FakeWS.all.push(this);
  }
  send(d: string) {
    this.sent.push(d);
  }
  close() {
    this.closed = true;
    this.readyState = 3;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  drop() {
    this.readyState = 3;
    this.onclose?.();
  }
}

const sync = (v: number): ActiveStateSyncEvent => ({ type: "ACTIVE_STATE_SYNC", state_version: v, active_node_id: "node_arch", active_step_index: 0, pinned: false });

function setup(maySend?: () => boolean) {
  const statuses: LinkStatus[] = [];
  const events: WsEvent[] = [];
  const link = openLaneBLink("ws://x", { onEvent: (e) => events.push(e), onStatus: (s) => statuses.push(s) }, maySend);
  return { link, statuses, events };
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeWS.all = [];
  FakeWS.throwNext = false;
  vi.stubGlobal("WebSocket", FakeWS);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("openLaneBLink", () => {
  it("reports connecting then online", () => {
    const { statuses } = setup();
    expect(statuses).toEqual(["connecting"]);
    FakeWS.all[0]!.open();
    expect(statuses).toEqual(["connecting", "online"]);
  });

  it("delivers valid frames and ignores malformed ones", () => {
    const { events } = setup();
    const ws = FakeWS.all[0]!;
    ws.open();
    ws.onmessage?.({ data: "{nope" });
    ws.onmessage?.({ data: JSON.stringify({ type: "LISTENING", rms_level: 5 }) });
    ws.onmessage?.({ data: new ArrayBuffer(1) });
    ws.onmessage?.({ data: JSON.stringify({ type: "LISTENING", rms_level: 0.5 }) });
    expect(events).toEqual([{ type: "LISTENING", rms_level: 0.5 }]);
  });

  it("sends the newest state when the socket opens", () => {
    const { link } = setup();
    link.send(sync(1));
    link.send(sync(2));
    const ws = FakeWS.all[0]!;
    expect(ws.sent).toEqual([]);
    ws.open();
    expect(ws.sent.map((s) => JSON.parse(s).state_version)).toEqual([2]);
  });

  it("sends immediately while online", () => {
    const { link } = setup();
    const ws = FakeWS.all[0]!;
    ws.open();
    link.send(sync(7));
    expect(JSON.parse(ws.sent.at(-1)!).state_version).toBe(7);
  });

  it("resends the newest state on every reconnect, including one sent while online", () => {
    const { link, statuses } = setup();
    FakeWS.all[0]!.open();
    link.send(sync(3));
    FakeWS.all[0]!.drop();
    expect(statuses.at(-1)).toBe("offline");
    link.send(sync(4));
    vi.advanceTimersByTime(500);
    const ws2 = FakeWS.all[1]!;
    expect(statuses.at(-1)).toBe("connecting");
    ws2.open();
    expect(ws2.sent.map((s) => JSON.parse(s).state_version)).toEqual([4]);
    ws2.drop();
    vi.advanceTimersByTime(500);
    FakeWS.all[2]!.open();
    expect(FakeWS.all[2]!.sent.map((s) => JSON.parse(s).state_version)).toEqual([4]);
  });

  it("sends on open even if the state was sent while previously online and not changed since", () => {
    const { link } = setup();
    FakeWS.all[0]!.open();
    link.send(sync(1));
    FakeWS.all[0]!.drop();
    vi.advanceTimersByTime(500);
    FakeWS.all[1]!.open();
    expect(FakeWS.all[1]!.sent).toHaveLength(1);
  });

  it("backs off exponentially with a cap, and resets after a successful open", () => {
    setup();
    const delays: number[] = [];
    for (let i = 0; i < 7; i++) {
      const before = FakeWS.all.length;
      FakeWS.all[i]!.drop();
      let waited = 0;
      while (FakeWS.all.length === before) {
        vi.advanceTimersByTime(100);
        waited += 100;
      }
      delays.push(waited);
    }
    expect(delays).toEqual([500, 1000, 2000, 4000, 8000, 8000, 8000]);
    FakeWS.all.at(-1)!.open();
    FakeWS.all.at(-1)!.drop();
    const n = FakeWS.all.length;
    vi.advanceTimersByTime(500);
    expect(FakeWS.all.length).toBe(n + 1);
  });

  it("treats error and close of the same socket as one loss", () => {
    setup();
    const ws = FakeWS.all[0]!;
    ws.onerror?.();
    ws.drop();
    vi.advanceTimersByTime(10_000);
    expect(FakeWS.all).toHaveLength(2);
  });

  it("reports a constructor exception as offline and retries", () => {
    FakeWS.throwNext = true;
    const { statuses } = setup();
    expect(statuses.at(-1)).toBe("offline");
    FakeWS.throwNext = false;
    vi.advanceTimersByTime(500);
    expect(FakeWS.all).toHaveLength(1);
    expect(statuses.at(-1)).toBe("connecting");
  });

  it("sends executed transitions while online and never replays them on reconnect", () => {
    const { link } = setup();
    const goto = { type: "GOTO_NODE", target_id: "node_metrics", transition_ms: 450 } as const;
    link.sendTrace(goto);
    const ws = FakeWS.all[0]!;
    expect(ws.sent).toEqual([]);
    ws.open();
    link.sendTrace(goto);
    expect(ws.sent.map((s) => JSON.parse(s))).toEqual([goto]);
    link.send(sync(1));
    ws.drop();
    vi.advanceTimersByTime(500);
    const ws2 = FakeWS.all[1]!;
    ws2.open();
    expect(ws2.sent.map((s) => JSON.parse(s))).toEqual([sync(1)]);
    link.close();
    link.sendTrace({ type: "REVEAL_STEP", target_id: "node_arch", step_index: 1, transition_ms: 450 });
    expect(ws2.sent.map((s) => JSON.parse(s))).toEqual([sync(1)]);
  });

  it("sends nothing while it may not, not even the last state after a reconnect", () => {
    let may = true;
    const { link, events } = setup(() => may);
    FakeWS.all[0]!.open();
    link.send(sync(1));
    may = false;
    FakeWS.all[0]!.drop();
    vi.advanceTimersByTime(500);
    const ws = FakeWS.all[1]!;
    ws.open();
    link.send(sync(2));
    link.sendTrace({ type: "GOTO_NODE", target_id: "node_metrics", transition_ms: 450 });
    expect(ws.sent).toEqual([]);
    ws.onmessage?.({ data: JSON.stringify({ type: "LISTENING", rms_level: 0.5 }) });
    expect(events).toHaveLength(1);
    may = true;
    link.send(sync(3));
    expect(ws.sent.map((s) => JSON.parse(s))).toEqual([sync(3)]);
  });

  it("does not throw if send itself throws", () => {
    const { link } = setup();
    const ws = FakeWS.all[0]!;
    ws.open();
    ws.send = () => {
      throw new Error("boom");
    };
    expect(() => link.send(sync(1))).not.toThrow();
  });

  it("close stops reconnects, callbacks and sends", () => {
    const { link, statuses, events } = setup();
    const ws = FakeWS.all[0]!;
    ws.open();
    link.close();
    expect(ws.closed).toBe(true);
    const count = statuses.length;
    ws.onmessage?.({ data: JSON.stringify({ type: "LISTENING", rms_level: 0.5 }) });
    ws.drop();
    ws.onopen?.();
    link.send(sync(9));
    vi.advanceTimersByTime(60_000);
    expect(FakeWS.all).toHaveLength(1);
    expect(events).toEqual([]);
    expect(statuses).toHaveLength(count);
    expect(ws.sent).toEqual([]);
  });

  it("close cancels a pending reconnect", () => {
    const { link } = setup();
    FakeWS.all[0]!.drop();
    link.close();
    vi.advanceTimersByTime(60_000);
    expect(FakeWS.all).toHaveLength(1);
  });

  it("ignores events from a replaced socket", () => {
    const { events } = setup();
    const old = FakeWS.all[0]!;
    old.drop();
    vi.advanceTimersByTime(500);
    old.onmessage?.({ data: JSON.stringify({ type: "LISTENING", rms_level: 0.5 }) });
    expect(events).toEqual([]);
  });
});
