import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { whitelist } from "../manifest";
import { parseFrame } from "./inbound";
import { runScenario, scenarios, type SimulatedAction } from "./simulator";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const byId = (id: string) => scenarios.find((s) => s.id === id)!;
const events = (id: string) => byId(id).timeline.flatMap((t) => (t.action.type === "event" ? [t.action.event] : []));

describe("scenarios", () => {
  it("has the six ids with Spanish labels", () => {
    expect(scenarios.map((s) => s.id)).toEqual(["go-metrics", "next-step", "qa-latency", "undo", "negated", "corrected"]);
    for (const s of scenarios) expect(s.label).toMatch(/[a-záéíóúñ]/i);
  });
  it("has unique ids and ordered timelines with pulses", () => {
    expect(new Set(scenarios.map((s) => s.id)).size).toBe(scenarios.length);
    for (const s of scenarios) {
      const t = s.timeline.map((x) => x.atMs);
      expect(t).toEqual([...t].sort((a, b) => a - b));
      expect(events(s.id).some((e) => e.type === "LISTENING")).toBe(true);
    }
  });
  it("every event passes parseFrame", () => {
    for (const s of scenarios)
      for (const e of events(s.id)) expect(parseFrame(JSON.stringify(e)), `${s.id}: ${JSON.stringify(e)}`).toEqual(e);
  });
  it("every target exists in the manifest", () => {
    for (const s of scenarios)
      for (const { action } of s.timeline) {
        if (action.type === "event" && action.event.type === "ANTICIPATING") {
          if ("candidate_node_id" in action.event) {
            expect(whitelist.hasNode(action.event.candidate_node_id)).toBe(true);
          } else {
            expect(whitelist.hasQaCard(action.event.candidate_qa_id)).toBe(true);
          }
        }
        if (action.type === "propose" && action.intent.type === "goto") expect(whitelist.hasNode(action.intent.nodeId)).toBe(true);
        if (action.type === "propose" && action.intent.type === "show_qa") expect(whitelist.hasQaCard(action.intent.qaId)).toBe(true);
      }
  });

  it("go-metrics: growing partials, a final, then ANTICIPATING node_metrics", () => {
    const e = events("go-metrics");
    const tr = e.filter((x) => x.type === "TRANSCRIPT_UPDATE");
    expect(new Set(tr.map((x) => x.segment_id)).size).toBe(1);
    expect(tr.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < tr.length; i++) expect(tr[i]!.text.length).toBeGreaterThan(tr[i - 1]!.text.length);
    expect(tr.at(-1)).toMatchObject({ text: "veamos los números", is_final: true });
    expect(tr.slice(0, -1).every((x) => !x.is_final)).toBe(true);
    const ant = e.filter((x) => x.type === "ANTICIPATING");
    expect(ant).toHaveLength(1);
    expect(ant[0]).toMatchObject({ candidate_node_id: "node_metrics" });
  });
  it("next-step proposes the next step locally", () => {
    expect(byId("next-step").timeline.some((t) => t.action.type === "propose_next_step")).toBe(true);
    expect(events("next-step").some((e) => e.type === "TRANSCRIPT_UPDATE" && e.text.includes("siguiente punto"))).toBe(true);
  });
  it("qa-latency proposes the card", () => {
    expect(byId("qa-latency").timeline.some((t) => t.action.type === "propose" && t.action.intent.type === "show_qa" && t.action.intent.qaId === "qa_latency")).toBe(true);
  });
  it("undo emits UNDO_LAST_TRANSITION after the phrase", () => {
    const e = events("undo");
    expect(e.some((x) => x.type === "TRANSCRIPT_UPDATE" && x.text.includes("volver atrás"))).toBe(true);
    expect(e.some((x) => x.type === "UNDO_LAST_TRANSITION")).toBe(true);
  });
  it("negated produces transcript and pulses only", () => {
    const e = events("negated");
    expect(e.some((x) => x.type === "TRANSCRIPT_UPDATE" && x.text.includes("aún no veamos los números"))).toBe(true);
    expect(e.every((x) => x.type === "TRANSCRIPT_UPDATE" || x.type === "LISTENING")).toBe(true);
    expect(byId("negated").timeline.every((t) => t.action.type === "event")).toBe(true);
  });
  it("corrected replaces one candidate with another", () => {
    const ant = events("corrected")
      .filter((x) => x.type === "ANTICIPATING")
      .map((x) => ("candidate_node_id" in x ? x.candidate_node_id : x.candidate_qa_id));
    expect(ant).toHaveLength(2);
    expect(ant[0]).not.toBe(ant[1]);
  });
});

describe("runScenario", () => {
  const sc = { id: "t", label: "t", timeline: [0, 100, 300].map((atMs) => ({ atMs, action: { type: "propose_next_step" } as SimulatedAction })) };
  it("emits at the scheduled times", () => {
    const got: number[] = [];
    runScenario(sc, () => got.push(Date.now()));
    const t0 = Date.now();
    vi.advanceTimersByTime(0);
    expect(got).toHaveLength(1);
    vi.advanceTimersByTime(100);
    expect(got).toHaveLength(2);
    vi.advanceTimersByTime(200);
    expect(got.map((t) => t - t0)).toEqual([0, 100, 300]);
  });
  it("cancel stops the remaining emissions", () => {
    const emit = vi.fn();
    const cancel = runScenario(sc, emit);
    vi.advanceTimersByTime(100);
    cancel();
    vi.advanceTimersByTime(1000);
    expect(emit).toHaveBeenCalledTimes(2);
  });
  it("cancelling every real scenario mid-flight leaves nothing pending", () => {
    for (const s of scenarios) runScenario(s, () => {})();
    expect(vi.getTimerCount()).toBe(0);
  });
  it("emits every action of every scenario in order", () => {
    for (const s of scenarios) {
      const got: SimulatedAction[] = [];
      runScenario(s, (a) => got.push(a));
      vi.runAllTimers();
      expect(got).toEqual(s.timeline.map((t) => t.action));
    }
  });
});
