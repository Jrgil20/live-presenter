import { describe, expect, it } from "vitest";
import { ActiveStateSyncTracker } from "../../../lane-b/src/state/active-state-sync";
import { matchLexicalDecision } from "../../../lane-b/src/router/lexical";
import { whitelist, manifest } from "../manifest";
import type { ApplyResult, Intent, Session } from "../types";
import { BLACKLIST_MS, COOLDOWN_MS, TRANSITION_MS, applyIntent, createSession, toActiveStateSync } from "./session";

const T0 = 1_000_000;
const start = () => createSession("node_intro", T0);
const ok = (r: ApplyResult): Session => {
  if (!r.ok) throw new Error(`rejected: ${r.reason}`);
  return r.session;
};
const run = (s: Session, intent: Intent, now = T0 + 10) => ok(applyIntent(s, intent, whitelist, now));
const rejected = (s: Session, intent: Intent) => {
  const r = applyIntent(s, intent, whitelist, T0 + 10);
  if (r.ok) throw new Error("expected rejection");
  expect(r.session).toBe(s);
  return r.reason;
};

describe("createSession", () => {
  it("starts at step 0 with the start time as version", () => {
    const s = start();
    expect(s.view).toEqual({ stateVersion: T0, nodeId: "node_intro", stepIndex: 0, qaId: null, pinned: false, undoNodeId: null });
    expect(s.history).toEqual([]);
    expect(s.trace).toEqual([]);
    expect(s.blacklist).toBeNull();
  });
  it("continues a restored view with a strictly higher version", () => {
    const restored = { stateVersion: T0 + 5_000, nodeId: "node_arch", stepIndex: 2, qaId: "qa_latency", pinned: true, undoNodeId: null };
    const s = createSession("node_intro", T0, restored);
    expect(s.view).toMatchObject({ nodeId: "node_arch", stepIndex: 2, qaId: "qa_latency", pinned: true });
    expect(s.view.stateVersion).toBeGreaterThan(restored.stateVersion);
    expect(createSession("node_intro", T0 + 9_000, restored).view.stateVersion).toBeGreaterThan(restored.stateVersion);
  });
});

describe("restored undo block", () => {
  const block = { nodeId: "node_metrics", until: T0 + 5_000 };
  it("continues with the view it was saved with, and never without one", () => {
    const restored = { stateVersion: T0, nodeId: "node_arch", stepIndex: 0, qaId: null, pinned: false, undoNodeId: "node_metrics" };
    expect(createSession("node_intro", T0, restored, [], block).blacklist).toEqual(block);
    expect(createSession("node_intro", T0, null, [], block).blacklist).toBeNull();
  });
});

describe("goto", () => {
  it("jumps to step 0, clears card and pin, bumps version by 1, records trace and cooldown", () => {
    let s = run(start(), { type: "goto", nodeId: "node_arch" });
    s = run(s, { type: "reveal", nodeId: "node_arch", stepIndex: 2 });
    s = run(s, { type: "show_qa", qaId: "qa_latency" });
    s = run(s, { type: "toggle_pin" });
    const before = s.view.stateVersion;
    const r = run(s, { type: "goto", nodeId: "node_metrics" }, T0 + 500);
    expect(r.view).toMatchObject({ nodeId: "node_metrics", stepIndex: 0, qaId: null, pinned: false, stateVersion: before + 1 });
    expect(r.cooldownUntil).toBe(T0 + 500 + TRANSITION_MS + COOLDOWN_MS);
    expect(r.trace.at(-1)).toEqual({ type: "GOTO_NODE", target_id: "node_metrics", transition_ms: TRANSITION_MS });
  });
  it("rejects unknown nodes and the active node with no card", () => {
    const s = start();
    expect(rejected(s, { type: "goto", nodeId: "node_nope" })).toBe("not_whitelisted");
    expect(rejected(s, { type: "goto", nodeId: "node_intro" })).toBe("no_change");
  });
  it("jumping to the active node with a card open closes the card", () => {
    const s = run(run(start(), { type: "reveal", nodeId: "node_intro", stepIndex: 1 }), { type: "show_qa", qaId: "qa_offline" });
    const r = run(s, { type: "goto", nodeId: "node_intro" });
    expect(r.view).toMatchObject({ nodeId: "node_intro", stepIndex: 1, qaId: null });
  });
});

describe("reveal", () => {
  it("skips ahead within bounds and traces", () => {
    const s = run(run(start(), { type: "goto", nodeId: "node_arch" }), { type: "reveal", nodeId: "node_arch", stepIndex: 2 });
    expect(s.view.stepIndex).toBe(2);
    expect(s.trace.at(-1)).toEqual({ type: "REVEAL_STEP", target_id: "node_arch", step_index: 2, transition_ms: TRANSITION_MS });
  });
  it("enforces bounds, node match, monotonic index and no open card", () => {
    const s = start();
    expect(rejected(s, { type: "reveal", nodeId: "node_intro", stepIndex: 2 })).toBe("not_whitelisted");
    expect(rejected(s, { type: "reveal", nodeId: "node_intro", stepIndex: -1 })).toBe("not_whitelisted");
    expect(rejected(s, { type: "reveal", nodeId: "node_intro", stepIndex: 0.5 })).toBe("not_whitelisted");
    expect(rejected(s, { type: "reveal", nodeId: "node_zzz", stepIndex: 0 })).toBe("not_whitelisted");
    expect(rejected(s, { type: "reveal", nodeId: "node_arch", stepIndex: 1 })).toBe("inactive_node");
    expect(rejected(s, { type: "reveal", nodeId: "node_intro", stepIndex: 0 })).toBe("no_change");
    const r = run(s, { type: "reveal", nodeId: "node_intro", stepIndex: 1 });
    expect(rejected(r, { type: "reveal", nodeId: "node_intro", stepIndex: 1 })).toBe("no_change");
    expect(rejected(r, { type: "reveal", nodeId: "node_intro", stepIndex: 0 })).toBe("no_change");
    const c = run(r, { type: "show_qa", qaId: "qa_latency" });
    expect(rejected(c, { type: "reveal", nodeId: "node_intro", stepIndex: 1 })).toBe("qa_open");
  });
});

describe("cards", () => {
  it("overlays without touching node or step, dismiss restores them", () => {
    const base = run(run(start(), { type: "goto", nodeId: "node_arch" }), { type: "reveal", nodeId: "node_arch", stepIndex: 1 });
    const c = run(base, { type: "show_qa", qaId: "qa_latency" });
    expect(c.view).toMatchObject({ nodeId: "node_arch", stepIndex: 1, qaId: "qa_latency" });
    expect(c.trace.at(-1)).toEqual({ type: "SHOW_QA_CARD", target_id: "qa_latency", transition_ms: TRANSITION_MS });
    const d = run(c, { type: "dismiss_qa" });
    expect(d.view).toMatchObject({ nodeId: "node_arch", stepIndex: 1, qaId: null });
    expect(d.view.stateVersion).toBe(c.view.stateVersion + 1);
    expect(d.trace).toEqual(c.trace);
  });
  it("rejects unknown card, same card again, and dismiss with none open", () => {
    const s = start();
    expect(rejected(s, { type: "show_qa", qaId: "qa_nope" })).toBe("not_whitelisted");
    expect(rejected(s, { type: "dismiss_qa" })).toBe("no_change");
    expect(rejected(run(s, { type: "show_qa", qaId: "qa_offline" }), { type: "show_qa", qaId: "qa_offline" })).toBe("no_change");
  });
  it("can swap to another card", () => {
    const s = run(run(start(), { type: "show_qa", qaId: "qa_offline" }), { type: "show_qa", qaId: "qa_latency" });
    expect(s.view.qaId).toBe("qa_latency");
  });
  it("dismiss does not start the cooldown", () => {
    const c = run(start(), { type: "show_qa", qaId: "qa_offline" }, T0);
    const d = run(c, { type: "dismiss_qa" }, T0 + 5_000);
    expect(d.cooldownUntil).toBe(c.cooldownUntil);
  });
});

describe("pin", () => {
  it("toggles, bumps version, no trace, no cooldown", () => {
    const s = start();
    const p = run(s, { type: "toggle_pin" });
    expect(p.view.pinned).toBe(true);
    expect(p.view.stateVersion).toBe(s.view.stateVersion + 1);
    expect(p.trace).toEqual([]);
    expect(p.cooldownUntil).toBe(s.cooldownUntil);
    expect(run(p, { type: "toggle_pin" }).view.pinned).toBe(false);
  });
});

describe("undo", () => {
  it("reverts exact chains across goto, reveal and card", () => {
    const s0 = start();
    const s1 = run(s0, { type: "reveal", nodeId: "node_intro", stepIndex: 1 });
    const s2 = run(s1, { type: "goto", nodeId: "node_arch" });
    const s3 = run(s2, { type: "reveal", nodeId: "node_arch", stepIndex: 2 });
    const s4 = run(s3, { type: "show_qa", qaId: "qa_latency" });
    const snap = (s: Session) => ({ nodeId: s.view.nodeId, stepIndex: s.view.stepIndex, qaId: s.view.qaId });
    const u1 = run(s4, { type: "undo" });
    expect(snap(u1)).toEqual(snap(s3));
    const u2 = run(u1, { type: "undo" });
    expect(snap(u2)).toEqual(snap(s2));
    const u3 = run(u2, { type: "undo" });
    expect(snap(u3)).toEqual(snap(s1));
    const u4 = run(u3, { type: "undo" });
    expect(snap(u4)).toEqual(snap(s0));
    expect(rejected(u4, { type: "undo" })).toBe("nothing_to_undo");
  });
  it("skips entries identical to the current view after a dismissed card", () => {
    const a = run(start(), { type: "goto", nodeId: "node_arch" });
    const c = run(a, { type: "show_qa", qaId: "qa_latency" });
    const d = run(c, { type: "dismiss_qa" });
    const u = run(d, { type: "undo" });
    expect(u.view).toMatchObject({ nodeId: "node_intro", stepIndex: 0, qaId: null });
  });
  it("rejects when the only entries equal the current view", () => {
    const d = run(run(start(), { type: "show_qa", qaId: "qa_latency" }), { type: "dismiss_qa" });
    expect(rejected(d, { type: "undo" })).toBe("nothing_to_undo");
  });
  it("blacklists the node left behind only when the node changed", () => {
    const g = run(start(), { type: "goto", nodeId: "node_arch" }, T0);
    const u = run(g, { type: "undo" }, T0 + 100);
    expect(u.blacklist).toEqual({ nodeId: "node_arch", until: T0 + 100 + BLACKLIST_MS });
    expect(u.view.undoNodeId).toBe("node_arch");
    const c = run(start(), { type: "show_qa", qaId: "qa_latency" });
    const cu = run(c, { type: "undo" });
    expect(cu.blacklist).toBeNull();
    expect(cu.view.undoNodeId).toBeNull();
  });
  it("keeps undoNodeId until the next change, then clears it", () => {
    const u = run(run(start(), { type: "goto", nodeId: "node_arch" }), { type: "undo" });
    for (const intent of [
      { type: "toggle_pin" },
      { type: "show_qa", qaId: "qa_offline" },
      { type: "goto", nodeId: "node_metrics" },
      { type: "reveal", nodeId: "node_intro", stepIndex: 1 }
    ] as Intent[]) {
      expect(run(u, intent).view.undoNodeId).toBeNull();
    }
    expect(rejected(u, { type: "goto", nodeId: "node_intro" })).toBe("no_change");
    expect(u.view.undoNodeId).toBe("node_arch");
  });
  it("clears the pin, adds no trace, bumps version, starts no cooldown", () => {
    const g = run(start(), { type: "goto", nodeId: "node_arch" }, T0);
    const p = run(g, { type: "toggle_pin" });
    const u = run(p, { type: "undo" }, T0 + 50_000);
    expect(u.view.pinned).toBe(false);
    expect(u.trace).toEqual(g.trace);
    expect(u.view.stateVersion).toBe(p.view.stateVersion + 1);
    expect(u.cooldownUntil).toBe(g.cooldownUntil);
  });
  it("undoing a pinned undo-less view still works with only a pin change in between", () => {
    const g = run(start(), { type: "goto", nodeId: "node_arch" });
    const p = run(g, { type: "toggle_pin" });
    expect(run(p, { type: "undo" }).view.nodeId).toBe("node_intro");
  });
});

describe("immutability and versions", () => {
  it("never mutates the input session", () => {
    const s = run(start(), { type: "goto", nodeId: "node_arch" });
    const frozen = structuredClone(s);
    for (const intent of [
      { type: "goto", nodeId: "node_metrics" },
      { type: "reveal", nodeId: "node_arch", stepIndex: 2 },
      { type: "show_qa", qaId: "qa_latency" },
      { type: "toggle_pin" },
      { type: "undo" },
      { type: "dismiss_qa" },
      { type: "goto", nodeId: "node_x" }
    ] as Intent[]) {
      applyIntent(s, intent, whitelist, T0 + 1);
      expect(s).toEqual(frozen);
    }
  });
  it("rejections leave the session untouched", () => {
    const s = start();
    const r = applyIntent(s, { type: "goto", nodeId: "nope" }, whitelist, T0);
    expect(r.ok).toBe(false);
    expect(r.session).toBe(s);
  });
});

describe("toActiveStateSync", () => {
  it("maps a view and omits null optionals", () => {
    const s = run(run(start(), { type: "goto", nodeId: "node_arch" }), { type: "reveal", nodeId: "node_arch", stepIndex: 2 });
    const e = toActiveStateSync(s.view);
    expect(e).toEqual({ type: "ACTIVE_STATE_SYNC", state_version: s.view.stateVersion, active_node_id: "node_arch", active_step_index: 3, pinned: false });
    expect("active_qa_id" in e).toBe(false);
    expect("undo_node_id" in e).toBe(false);
  });
  it("includes card and undo node when set", () => {
    const u = run(run(start(), { type: "goto", nodeId: "node_arch" }), { type: "undo" });
    expect(toActiveStateSync(u.view).undo_node_id).toBe("node_arch");
    expect(toActiveStateSync(run(start(), { type: "show_qa", qaId: "qa_offline" }).view).active_qa_id).toBe("qa_offline");
  });
  it("makes Lane B suggest the next hidden step, and none when all are visible", () => {
    const heard = (s: Session) => {
      const sync = toActiveStateSync(s.view);
      return matchLexicalDecision(manifest, whitelist, "siguiente punto", sync.active_node_id, sync.active_step_index);
    };
    const arrived = run(start(), { type: "goto", nodeId: "node_arch" });
    expect(heard(arrived)).toMatchObject({ kind: "PRELOAD", candidate: { action: "REVEAL_STEP", step_index: 1 } });
    const complete = run(arrived, { type: "reveal", nodeId: "node_arch", stepIndex: 2 });
    expect(heard(complete).kind).not.toBe("PRELOAD");
  });
  it("every reachable state is accepted by Lane B's tracker", () => {
    const tracker = new ActiveStateSyncTracker(whitelist);
    const intents: Intent[] = [{ type: "toggle_pin" }, { type: "undo" }, { type: "dismiss_qa" }];
    for (const n of manifest.nodes) {
      intents.push({ type: "goto", nodeId: n.topic_id });
      n.steps.forEach((_, i) => intents.push({ type: "reveal", nodeId: n.topic_id, stepIndex: i }));
    }
    for (const q of manifest.qa_bank) intents.push({ type: "show_qa", qaId: q.qa_id });
    let s = start();
    expect(tracker.apply(toActiveStateSync(s.view)).accepted).toBe(true);
    let applied = 0;
    // Deterministic pseudo-random walk over all intents.
    let seed = 7;
    for (let i = 0; i < 400; i++) {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      const intent = intents[seed % intents.length]!;
      const r = applyIntent(s, intent, whitelist, T0 + i * 10);
      if (!r.ok) continue;
      s = r.session;
      applied++;
      expect(tracker.apply(toActiveStateSync(s.view))).toEqual({ accepted: true, stateVersion: s.view.stateVersion });
    }
    expect(applied).toBeGreaterThan(50);
  });
});
