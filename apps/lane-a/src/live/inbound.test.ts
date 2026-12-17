import { describe, expect, it } from "vitest";
import examples from "../../../../examples/ws-events.example.json";
import type { WsEvent } from "@live-presenter/contracts";
import type { TranscriptSegment } from "../types";
import { interpret, mergeSegment, parseFrame } from "./inbound";

const ok = (o: unknown) => parseFrame(JSON.stringify(o));

describe("parseFrame", () => {
  it.each(examples.map((e, i) => [i, e] as const))("accepts example %i", (_i, e) => {
    expect(ok(e)).toEqual(e);
  });
  it("accepts only strings", () => {
    expect(parseFrame({ type: "LISTENING", rms_level: 0.1 })).toBeNull();
    expect(parseFrame(new ArrayBuffer(2))).toBeNull();
    expect(parseFrame(null)).toBeNull();
    expect(parseFrame(undefined)).toBeNull();
    expect(parseFrame(42)).toBeNull();
  });
  it("never throws on junk", () => {
    for (const s of ["", "{", "null", "[]", "42", '"x"', "{}", '{"type":1}', '{"type":"NOPE"}']) {
      expect(parseFrame(s)).toBeNull();
    }
  });
  it("rejects inherited property names used as extra keys", () => {
    expect(parseFrame('{"type":"LISTENING","rms_level":0.1,"__proto__":{"x":1}}')).toBeNull();
    expect(ok({ type: "LISTENING", rms_level: 0.1, toString: 1 })).toBeNull();
    expect(ok({ type: "LISTENING", rms_level: 0.1, constructor: 1 })).toBeNull();
    expect(ok({ type: "GOTO_NODE", target_id: "a", transition_ms: 1, hasOwnProperty: 1 })).toBeNull();
  });
  const bad: [string, unknown][] = [
    ["extra property", { type: "LISTENING", rms_level: 0.1, x: 1 }],
    ["rms above 1", { type: "LISTENING", rms_level: 1.1 }],
    ["rms below 0", { type: "LISTENING", rms_level: -0.1 }],
    ["rms string", { type: "LISTENING", rms_level: "0.1" }],
    ["missing rms", { type: "LISTENING" }],
    ["empty candidate", { type: "ANTICIPATING", candidate_node_id: "", confidence: 0.5 }],
    ["confidence above 1", { type: "ANTICIPATING", candidate_node_id: "a", confidence: 2 }],
    ["confidence below 0", { type: "ANTICIPATING", candidate_node_id: "a", confidence: -0.1 }],
    ["anticipating unknown action", { type: "ANTICIPATING", candidate_action: "GOTO_NODE", candidate_node_id: "a", confidence: 0.5 }],
    ["anticipating step missing index", { type: "ANTICIPATING", candidate_action: "REVEAL_STEP", candidate_node_id: "a", confidence: 0.5 }],
    ["anticipating step empty node", { type: "ANTICIPATING", candidate_action: "REVEAL_STEP", candidate_node_id: "", step_index: 0, confidence: 0.5 }],
    ["anticipating step fractional index", { type: "ANTICIPATING", candidate_action: "REVEAL_STEP", candidate_node_id: "a", step_index: 0.5, confidence: 0.5 }],
    ["anticipating step negative index", { type: "ANTICIPATING", candidate_action: "REVEAL_STEP", candidate_node_id: "a", step_index: -1, confidence: 0.5 }],
    ["anticipating step confidence above 1", { type: "ANTICIPATING", candidate_action: "REVEAL_STEP", candidate_node_id: "a", step_index: 0, confidence: 1.1 }],
    ["anticipating step with card id", { type: "ANTICIPATING", candidate_action: "REVEAL_STEP", candidate_node_id: "a", step_index: 0, confidence: 0.5, candidate_qa_id: "q" }],
    ["anticipating card missing qa id", { type: "ANTICIPATING", candidate_action: "SHOW_QA_CARD", confidence: 0.5 }],
    ["anticipating card empty qa id", { type: "ANTICIPATING", candidate_action: "SHOW_QA_CARD", candidate_qa_id: "", confidence: 0.5 }],
    ["anticipating card negative confidence", { type: "ANTICIPATING", candidate_action: "SHOW_QA_CARD", candidate_qa_id: "q", confidence: -1 }],
    ["anticipating card with node id", { type: "ANTICIPATING", candidate_action: "SHOW_QA_CARD", candidate_qa_id: "q", candidate_node_id: "a", confidence: 0.5 }],
    ["anticipating card extra step", { type: "ANTICIPATING", candidate_action: "SHOW_QA_CARD", candidate_qa_id: "q", step_index: 0, confidence: 0.5 }],
    ["goto without ms", { type: "GOTO_NODE", target_id: "a" }],
    ["goto negative ms", { type: "GOTO_NODE", target_id: "a", transition_ms: -1 }],
    ["reveal fractional step", { type: "REVEAL_STEP", target_id: "a", step_index: 0.5, transition_ms: 1 }],
    ["reveal negative step", { type: "REVEAL_STEP", target_id: "a", step_index: -1, transition_ms: 1 }],
    ["qa empty target", { type: "SHOW_QA_CARD", target_id: "", transition_ms: 1 }],
    ["pin without target", { type: "PIN_NODE" }],
    ["force empty target", { type: "FORCE_GOTO", target_id: "" }],
    ["dismiss empty target", { type: "DISMISS_QA", target_id: "" }],
    ["undo extra", { type: "UNDO_LAST_TRANSITION", y: 1 }],
    ["transcript empty segment", { type: "TRANSCRIPT_UPDATE", segment_id: "", text: "a", is_final: true, language: "es" }],
    ["transcript short language", { type: "TRANSCRIPT_UPDATE", segment_id: "s", text: "a", is_final: true, language: "e" }],
    ["transcript is_final string", { type: "TRANSCRIPT_UPDATE", segment_id: "s", text: "a", is_final: "no", language: "es" }],
    ["transcript text number", { type: "TRANSCRIPT_UPDATE", segment_id: "s", text: 1, is_final: true, language: "es" }],
    ["transcript empty phrase", { type: "TRANSCRIPT_UPDATE", segment_id: "s", text: "a", is_final: true, language: "es", active_phrases: [""] }],
    ["transcript phrases not array", { type: "TRANSCRIPT_UPDATE", segment_id: "s", text: "a", is_final: true, language: "es", active_phrases: "x" }],
    ["sync negative version", { type: "ACTIVE_STATE_SYNC", state_version: -1, active_node_id: "a", active_step_index: 0, pinned: false }],
    ["sync fractional version", { type: "ACTIVE_STATE_SYNC", state_version: 1.5, active_node_id: "a", active_step_index: 0, pinned: false }],
    ["sync pinned missing", { type: "ACTIVE_STATE_SYNC", state_version: 1, active_node_id: "a", active_step_index: 0 }],
    ["sync empty qa", { type: "ACTIVE_STATE_SYNC", state_version: 1, active_node_id: "a", active_step_index: 0, pinned: false, active_qa_id: "" }],
    ["array", [{ type: "LISTENING", rms_level: 0.1 }]]
  ];
  it.each(bad)("rejects %s", (_n, o) => {
    expect(ok(o)).toBeNull();
  });
  it("accepts boundary values", () => {
    expect(ok({ type: "LISTENING", rms_level: 0 })).not.toBeNull();
    expect(ok({ type: "LISTENING", rms_level: 1 })).not.toBeNull();
    expect(ok({ type: "GOTO_NODE", target_id: "a", transition_ms: 0 })).not.toBeNull();
    expect(ok({ type: "TRANSCRIPT_UPDATE", segment_id: "s", text: "", is_final: false, language: "es" })).not.toBeNull();
    expect(ok({ type: "UNDO_LAST_TRANSITION", target_id: "a" })).not.toBeNull();
    expect(ok({ type: "ANTICIPATING", candidate_action: "REVEAL_STEP", candidate_node_id: "a", step_index: 0, confidence: 0 })).not.toBeNull();
    expect(ok({ type: "ANTICIPATING", candidate_action: "SHOW_QA_CARD", candidate_qa_id: "qa", confidence: 1 })).not.toBeNull();
  });
});

describe("interpret", () => {
  const e = (x: WsEvent) => interpret(x);
  it("maps events", () => {
    expect(e({ type: "LISTENING", rms_level: 0.3 })).toEqual({ type: "pulse", level: 0.3 });
    expect(e({ type: "TRANSCRIPT_UPDATE", segment_id: "s", text: "hi", is_final: false, language: "es", active_phrases: ["a"] })).toEqual({
      type: "transcript",
      segment: { segmentId: "s", text: "hi", isFinal: false, language: "es", activePhrases: ["a"] }
    });
    expect(e({ type: "ANTICIPATING", candidate_node_id: "n", confidence: 0.7 })).toEqual({
      type: "propose",
      intent: { type: "goto", nodeId: "n" },
      confidence: 0.7
    });
    expect(
      e({ type: "ANTICIPATING", candidate_action: "REVEAL_STEP", candidate_node_id: "node_arch", step_index: 1, confidence: 0.8 })
    ).toEqual({
      type: "propose",
      intent: { type: "reveal", nodeId: "node_arch", stepIndex: 1 },
      confidence: 0.8
    });
    expect(e({ type: "ANTICIPATING", candidate_action: "SHOW_QA_CARD", candidate_qa_id: "qa_latency", confidence: 0.81 })).toEqual({
      type: "propose",
      intent: { type: "show_qa", qaId: "qa_latency" },
      confidence: 0.81
    });
    expect(e({ type: "UNDO_LAST_TRANSITION" })).toEqual({ type: "undo" });
  });
  it("defaults missing active_phrases to empty", () => {
    const r = e({ type: "TRANSCRIPT_UPDATE", segment_id: "s", text: "", is_final: true, language: "es" });
    expect(r).toMatchObject({ segment: { activePhrases: [] } });
  });
  it.each<WsEvent>([
    { type: "GOTO_NODE", target_id: "a", transition_ms: 1 },
    { type: "REVEAL_STEP", target_id: "a", step_index: 1, transition_ms: 1 },
    { type: "SHOW_QA_CARD", target_id: "a", transition_ms: 1 },
    { type: "PIN_NODE", target_id: "a" },
    { type: "FORCE_GOTO", target_id: "a" },
    { type: "DISMISS_QA" },
    { type: "ACTIVE_STATE_SYNC", state_version: 1, active_node_id: "a", active_step_index: 0, pinned: false }
  ])("ignores $type", (ev) => {
    expect(e(ev)).toEqual({ type: "ignored", eventType: ev.type });
  });
});

describe("mergeSegment", () => {
  const seg = (id: string, text = "t", isFinal = false): TranscriptSegment => ({ segmentId: id, text, isFinal, language: "es", activePhrases: [] });
  it("appends new ids without mutating", () => {
    const a = [seg("1")];
    const out = mergeSegment(a, seg("2"));
    expect(out.map((s) => s.segmentId)).toEqual(["1", "2"]);
    expect(a).toHaveLength(1);
  });
  it("replaces in place keeping order", () => {
    const a = [seg("1"), seg("2")];
    const out = mergeSegment(a, seg("1", "new"));
    expect(out.map((s) => s.text)).toEqual(["new", "t"]);
    expect(a[0]?.text).toBe("t");
  });
  it("ignores a partial after a final", () => {
    const a = [seg("1", "done", true)];
    expect(mergeSegment(a, seg("1", "late"))).toEqual(a);
  });
  it("keeps the newest 50", () => {
    let a: TranscriptSegment[] = [];
    for (let i = 0; i < 55; i++) a = mergeSegment(a, seg(String(i)));
    expect(a).toHaveLength(50);
    expect(a[0]?.segmentId).toBe("5");
    expect(a[49]?.segmentId).toBe("54");
  });
});
