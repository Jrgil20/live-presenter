import { afterEach, describe, expect, it, vi } from "vitest";
import { whitelist } from "../manifest";
import type { ConfirmedView } from "../types";
import { BLACKLIST_MS } from "./session";
import { loadBlacklist, loadHistory, loadTemplateId, loadView, openHudChannel, openStageChannel, saveTemplateId, saveView } from "./window-sync";

const view = (over: Partial<ConfirmedView> = {}): ConfirmedView => ({
  stateVersion: 10, nodeId: "node_arch", stepIndex: 1, qaId: null, pinned: false, undoNodeId: null, ...over
});
const tick = () => new Promise((r) => setTimeout(r, 20));
const closers: Array<() => void> = [];
afterEach(() => {
  closers.splice(0).forEach((c) => c());
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
});

function stage() {
  const views: ConfirmedView[] = [];
  const pulses: number[] = [];
  const templates: string[] = [];
  closers.push(openStageChannel(whitelist, { onView: (v) => views.push(v), onPulse: (l) => pulses.push(l), onTemplate: (id) => templates.push(id) }));
  return { views, pulses, templates };
}
function hud() {
  const h = openHudChannel();
  closers.push(() => h.close());
  return h;
}
const raw = (data: unknown) => {
  const c = new BroadcastChannel("live-presenter:stage");
  closers.push(() => c.close());
  c.postMessage(data);
};

describe("template", () => {
  it("reaches an open stage, and one opened later gets it before the view", async () => {
    const early = stage();
    const h = hud();
    h.publishTemplate("picnic");
    h.publishView(view());
    await tick();
    expect(early.templates).toEqual(["picnic"]);
    const order: string[] = [];
    closers.push(openStageChannel(whitelist, { onView: () => order.push("view"), onPulse: () => {}, onTemplate: (id) => order.push(id) }));
    await tick();
    expect(order).toEqual(["picnic", "view"]);
  });
  it("ignores a template that is not text", async () => {
    const s = stage();
    raw({ kind: "template", id: 3 });
    raw({ kind: "template" });
    await tick();
    expect(s.templates).toEqual([]);
  });
  it("is remembered per presentation", () => {
    expect(loadTemplateId("a")).toBeNull();
    saveTemplateId("a", "lima");
    expect(loadTemplateId("a")).toBe("lima");
    expect(loadTemplateId("b")).toBeNull();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("full"); });
    expect(() => saveTemplateId("a", "retro")).not.toThrow();
  });
});

describe("channel", () => {
  it("a stage opened after the HUD gets the last view", async () => {
    const h = hud();
    h.publishView(view());
    await tick();
    const s = stage();
    await tick();
    expect(s.views).toEqual([view()]);
  });
  it("a stage opened before the HUD gets the view on first publish", async () => {
    const s = stage();
    await tick();
    const h = hud();
    await tick();
    expect(s.views).toEqual([]);
    h.publishView(view());
    await tick();
    expect(s.views).toEqual([view()]);
  });
  it("ignores older views, accepts equal and newer", async () => {
    const s = stage();
    const h = hud();
    h.publishView(view({ stateVersion: 10 }));
    h.publishView(view({ stateVersion: 9, stepIndex: 0 }));
    h.publishView(view({ stateVersion: 10, stepIndex: 2 }));
    h.publishView(view({ stateVersion: 11, stepIndex: 2 }));
    await tick();
    expect(s.views.map((v) => v.stateVersion)).toEqual([10, 10, 11]);
  });
  it("clamps pulse to 0..1 and drops non-finite values", async () => {
    const s = stage();
    const h = hud();
    h.publishPulse(5);
    h.publishPulse(-2);
    h.publishPulse(0.4);
    h.publishPulse(Number.NaN);
    raw({ kind: "pulse", level: Infinity });
    raw({ kind: "pulse", level: "0.5" });
    await tick();
    expect(s.pulses).toEqual([1, 0, 0.4]);
  });
  it("rejects malformed and non-whitelisted messages", async () => {
    const s = stage();
    const bad: unknown[] = [
      null, 42, "x", {}, { kind: "view" }, { kind: "view", view: null },
      { kind: "view", view: view({ nodeId: "node_nope" }) },
      { kind: "view", view: view({ stepIndex: 3 }) },
      { kind: "view", view: view({ stepIndex: -1 }) },
      { kind: "view", view: view({ stepIndex: 0.5 }) },
      { kind: "view", view: view({ qaId: "qa_nope" }) },
      { kind: "view", view: view({ undoNodeId: "node_nope" }) },
      { kind: "view", view: view({ stateVersion: Number.NaN }) },
      { kind: "view", view: view({ stateVersion: "12" as unknown as number }) },
      { kind: "view", view: view({ pinned: "yes" as unknown as boolean }) },
      { kind: "view", view: { ...view(), qaId: undefined } },
      { kind: "other" }
    ];
    bad.forEach(raw);
    await tick();
    expect(s.views).toEqual([]);
    expect(s.pulses).toEqual([]);
  });
  it("accepts a valid view with a card and undo node, dropping extra fields", async () => {
    const s = stage();
    raw({ kind: "view", view: { ...view({ qaId: "qa_latency", undoNodeId: "node_intro", pinned: true }), transcript: "secret" } });
    await tick();
    expect(s.views).toEqual([view({ qaId: "qa_latency", undoNodeId: "node_intro", pinned: true })]);
  });
  it("sends nothing while another HUD drives the stage", async () => {
    let drives = false;
    const h = openHudChannel(() => drives);
    closers.push(() => h.close());
    const s = stage();
    h.publishTemplate("lima");
    h.publishView(view());
    h.publishPulse(1);
    await tick();
    expect([s.views, s.pulses, s.templates]).toEqual([[], [], []]);
    drives = true;
    const late = stage();
    await tick();
    expect(late.views).toEqual([view()]);
  });
  it("close stops delivery", async () => {
    const h = hud();
    const received: ConfirmedView[] = [];
    const close = openStageChannel(whitelist, { onView: (v) => received.push(v), onPulse: () => {}, onTemplate: () => {} });
    close();
    h.publishView(view());
    await tick();
    expect(received).toEqual([]);
  });
});

describe("saved view", () => {
  it("round-trips per presentation", () => {
    saveView("p1", view());
    expect(loadView("p1", whitelist)).toEqual(view());
    expect(loadView("p2", whitelist)).toBeNull();
  });
  it("returns null for malformed JSON and unknown targets", () => {
    sessionStorage.setItem("live-presenter:view:p1", "{nope");
    expect(loadView("p1", whitelist)).toBeNull();
    saveView("p1", view({ nodeId: "node_nope" }));
    expect(loadView("p1", whitelist)).toBeNull();
    saveView("p1", view({ stepIndex: 9 }));
    expect(loadView("p1", whitelist)).toBeNull();
    sessionStorage.setItem("live-presenter:view:p1", "null");
    expect(loadView("p1", whitelist)).toBeNull();
  });
  it("never throws when storage fails", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("denied"); });
    expect(() => saveView("p1", view())).not.toThrow();
    expect(loadView("p1", whitelist)).toBeNull();
  });
});

describe("saved history", () => {
  const entry = { nodeId: "node_intro", stepIndex: 1, qaId: null };
  const store = (history: unknown) =>
    sessionStorage.setItem("live-presenter:view:p1", JSON.stringify({ ...view(), history }));

  it("round-trips with the view, per presentation", () => {
    saveView("p1", view(), [entry, { ...entry, qaId: "qa_latency" }]);
    expect(loadHistory("p1", whitelist)).toEqual([entry, { ...entry, qaId: "qa_latency" }]);
    expect(loadView("p1", whitelist)).toEqual(view());
    expect(loadHistory("p2", whitelist)).toEqual([]);
  });
  it("is dropped whole when any entry is malformed or outside the manifest (R-CI-03)", () => {
    for (const bad of [null, "x", { ...entry, nodeId: "node_nope" }, { ...entry, stepIndex: 9 }, { ...entry, qaId: "qa_nope" }, { nodeId: "node_intro" }]) {
      store([entry, bad]);
      expect(loadHistory("p1", whitelist)).toEqual([]);
    }
    store("nope");
    expect(loadHistory("p1", whitelist)).toEqual([]);
    sessionStorage.setItem("live-presenter:view:p1", "{nope");
    expect(loadHistory("p1", whitelist)).toEqual([]);
  });
  it("keeps only the fields of a snapshot", () => {
    store([{ ...entry, transcript: "secret" }]);
    expect(loadHistory("p1", whitelist)).toEqual([entry]);
  });
});

describe("saved undo block", () => {
  const now = 1_000_000;
  const store = (blacklist: unknown) =>
    sessionStorage.setItem("live-presenter:view:p1", JSON.stringify({ ...view(), history: [], blacklist }));

  it("round-trips with the view, per presentation, until it ends", () => {
    const block = { nodeId: "node_metrics", until: now + BLACKLIST_MS };
    saveView("p1", view(), [], block);
    expect(loadBlacklist("p1", whitelist, now)).toEqual(block);
    expect(loadBlacklist("p1", whitelist, block.until - 1)).toEqual(block);
    expect(loadBlacklist("p1", whitelist, block.until)).toBeNull();
    expect(loadBlacklist("p2", whitelist, now)).toBeNull();
    expect(loadView("p1", whitelist)).toEqual(view());
    saveView("p1", view());
    expect(loadBlacklist("p1", whitelist, now)).toBeNull();
  });
  it("is dropped when malformed, outside the manifest or longer than an undo can set (R-CI-03)", () => {
    for (const bad of [
      null, "x", {}, { nodeId: "node_nope", until: now + 1 }, { nodeId: "node_metrics" }, { nodeId: "node_metrics", until: "9" },
      { nodeId: 3, until: now + 1 }, { nodeId: "node_metrics", until: now + BLACKLIST_MS + 1 }
    ]) {
      store(bad);
      expect(loadBlacklist("p1", whitelist, now)).toBeNull();
    }
    sessionStorage.setItem("live-presenter:view:p1", "{nope");
    expect(loadBlacklist("p1", whitelist, now)).toBeNull();
  });
  it("keeps only the fields of a block", () => {
    store({ nodeId: "node_metrics", until: now + 1, transcript: "secret" });
    expect(loadBlacklist("p1", whitelist, now)).toEqual({ nodeId: "node_metrics", until: now + 1 });
  });
});
