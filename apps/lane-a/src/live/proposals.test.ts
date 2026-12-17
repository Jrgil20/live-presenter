import { describe, expect, it } from "vitest";
import { whitelist } from "../manifest";
import type { Mode, ProposableIntent, Proposal, Session } from "../types";
import { acceptProposal, COUNTDOWN_MS, propose, type ProposeContext } from "./proposals";

const session = (over: Partial<Session> = {}, view: Partial<Session["view"]> = {}): Session => ({
  view: { stateVersion: 10, nodeId: "node_arch", stepIndex: 0, qaId: null, pinned: false, undoNodeId: null, ...view },
  history: [],
  blacklist: null,
  cooldownUntil: 0,
  trace: [],
  ...over
});

let n = 0;
const ctx = (s: Session, mode: Mode = "copilot", now = 5000): ProposeContext => ({
  session: s,
  whitelist,
  mode,
  now,
  newId: () => `p${++n}`
});

const goto = (nodeId: string): ProposableIntent => ({ type: "goto", nodeId });
const reveal = (stepIndex: number, nodeId = "node_arch"): ProposableIntent => ({ type: "reveal", nodeId, stepIndex });

describe("propose creates", () => {
  it("a goto proposal bound to the current version", () => {
    const p = propose(null, goto("node_metrics"), 0.8, ctx(session()));
    expect(p).toEqual({ id: expect.any(String), intent: goto("node_metrics"), confidence: 0.8, stateVersion: 10, countdownEndsAt: null });
  });
  it("a card proposal with null confidence", () => {
    const p = propose(null, { type: "show_qa", qaId: "qa_latency" }, null, ctx(session()));
    expect(p?.confidence).toBeNull();
  });
  it("a step proposal", () => {
    expect(propose(null, reveal(2), null, ctx(session()))?.intent).toEqual(reveal(2));
  });
});

describe("propose drops and returns current by reference", () => {
  const cur: Proposal = { id: "x", intent: goto("node_intro"), confidence: 0.5, stateVersion: 10, countdownEndsAt: null };
  const cases: [string, ProposableIntent, Session][] = [
    ["unknown node", goto("node_nope"), session()],
    ["unknown card", { type: "show_qa", qaId: "qa_nope" }, session()],
    ["unknown reveal node", reveal(1, "node_nope"), session({}, { nodeId: "node_nope" })],
    ["step out of range", reveal(3), session()],
    ["negative step", reveal(-1), session()],
    ["step at current", reveal(1), session({}, { stepIndex: 1 })],
    ["step below current", reveal(0), session({}, { stepIndex: 1 })],
    ["step for inactive node", reveal(1, "node_metrics"), session()],
    ["step while card open", reveal(1), session({}, { qaId: "qa_latency" })],
    ["goto active node", goto("node_arch"), session()],
    ["card already open", { type: "show_qa", qaId: "qa_latency" }, session({}, { qaId: "qa_latency" })],
    ["pinned other node", goto("node_metrics"), session({}, { pinned: true })],
    ["blacklisted node", goto("node_metrics"), session({ blacklist: { nodeId: "node_metrics", until: 5001 } })],
    ["cooldown", goto("node_metrics"), session({ cooldownUntil: 5001 })]
  ];
  it.each(cases)("%s", (_n, intent, s) => {
    expect(propose(cur, intent, 0.9, ctx(s))).toBe(cur);
    expect(propose(null, intent, 0.9, ctx(s))).toBeNull();
  });

  it("allows exactly at blacklist until", () => {
    const s = session({ blacklist: { nodeId: "node_metrics", until: 5000 } });
    expect(propose(null, goto("node_metrics"), 0.9, ctx(s))).not.toBeNull();
  });
  it("allows exactly at cooldownUntil", () => {
    expect(propose(null, goto("node_metrics"), 0.9, ctx(session({ cooldownUntil: 5000 })))).not.toBeNull();
  });
  it("a blacklist on another node does not block", () => {
    const s = session({ blacklist: { nodeId: "node_intro", until: 9000 } });
    expect(propose(null, goto("node_metrics"), 0.9, ctx(s))).not.toBeNull();
  });
  it("pinned does not block cards", () => {
    expect(propose(null, { type: "show_qa", qaId: "qa_latency" }, null, ctx(session({}, { pinned: true })))).not.toBeNull();
  });
});

describe("propose refresh and replace", () => {
  it("same target keeps id, refreshes confidence", () => {
    const a = propose(null, goto("node_metrics"), 0.6, ctx(session()))!;
    const b = propose(a, goto("node_metrics"), 0.9, ctx(session()))!;
    expect(b.id).toBe(a.id);
    expect(b.confidence).toBe(0.9);
    expect(b).not.toBe(a);
  });
  it("a different target replaces", () => {
    const a = propose(null, goto("node_metrics"), 0.6, ctx(session()))!;
    const b = propose(a, goto("node_intro"), 0.6, ctx(session()))!;
    expect(b.id).not.toBe(a.id);
  });
  it("same target with a newer stateVersion is a new proposal", () => {
    const a = propose(null, goto("node_metrics"), 0.6, ctx(session()))!;
    const b = propose(a, goto("node_metrics"), 0.6, ctx(session({}, { stateVersion: 11 })))!;
    expect(b.id).not.toBe(a.id);
    expect(b.stateVersion).toBe(11);
  });
  it("different reveal step is a different target", () => {
    const a = propose(null, reveal(1), null, ctx(session()))!;
    expect(propose(a, reveal(2), null, ctx(session()))!.id).not.toBe(a.id);
  });
  it("refresh does not restart an armed countdown", () => {
    const a = propose(null, reveal(1), null, ctx(session(), "guided", 5000))!;
    const b = propose(a, reveal(1), null, ctx(session(), "guided", 5300))!;
    expect(b.countdownEndsAt).toBe(5000 + COUNTDOWN_MS);
  });
});

describe("guided countdown", () => {
  it("arms for the next step", () => {
    expect(propose(null, reveal(1), null, ctx(session(), "guided", 5000))?.countdownEndsAt).toBe(5000 + COUNTDOWN_MS);
  });
  it("not when skipping ahead", () => {
    expect(propose(null, reveal(2), null, ctx(session(), "guided"))?.countdownEndsAt).toBeNull();
  });
  it("not in copilot", () => {
    expect(propose(null, reveal(1), null, ctx(session(), "copilot"))?.countdownEndsAt).toBeNull();
  });
  it("never for jumps or cards", () => {
    expect(propose(null, goto("node_metrics"), 0.9, ctx(session(), "guided"))?.countdownEndsAt).toBeNull();
    expect(propose(null, { type: "show_qa", qaId: "qa_latency" }, null, ctx(session(), "guided"))?.countdownEndsAt).toBeNull();
  });
});

describe("acceptProposal", () => {
  const p = (): Proposal => propose(null, goto("node_metrics"), 0.8, ctx(session()))!;
  it("returns the intent for matching id and version", () => {
    const x = p();
    expect(acceptProposal(x, x.id, session())).toEqual(goto("node_metrics"));
  });
  it("still works after a long wait (no expiry)", () => {
    const x = p();
    expect(acceptProposal(x, x.id, session({ cooldownUntil: 0 }))).not.toBeNull();
  });
  it("null for wrong id, stale version or no proposal", () => {
    const x = p();
    expect(acceptProposal(x, "other", session())).toBeNull();
    expect(acceptProposal(x, x.id, session({}, { stateVersion: 11 }))).toBeNull();
    expect(acceptProposal(null, "x", session())).toBeNull();
  });
});
