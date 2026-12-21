import type { WsEvent } from "@live-presenter/contracts";
import type { ProposableIntent } from "../types";

/** `propose_next_step` is a local rehearsal helper that resolves the next step when the timeline fires. */
export type SimulatedAction =
  | { type: "event"; event: WsEvent }
  | { type: "propose"; intent: Exclude<ProposableIntent, { type: "reveal" }> }
  | { type: "propose_next_step" };

export interface Scenario {
  id: string;
  label: string;
  timeline: { atMs: number; action: SimulatedAction }[];
}

const pulse = (atMs: number, rms_level: number): Scenario["timeline"][number] => ({
  atMs,
  action: { type: "event", event: { type: "LISTENING", rms_level } }
});

const say = (atMs: number, segment_id: string, text: string, is_final: boolean, active_phrases?: string[]): Scenario["timeline"][number] => ({
  atMs,
  action: {
    type: "event",
    event: { type: "TRANSCRIPT_UPDATE", segment_id, text, is_final, language: "es", ...(active_phrases && { active_phrases }) }
  }
});

const anticipate = (atMs: number, candidate_node_id: string, confidence: number): Scenario["timeline"][number] => ({
  atMs,
  action: { type: "event", event: { type: "ANTICIPATING", candidate_node_id, confidence } }
});

export const scenarios: Scenario[] = [
  {
    id: "go-metrics",
    label: "Veamos los números",
    timeline: [
      pulse(0, 0.3),
      say(300, "sim_metrics", "veamos", false),
      pulse(500, 0.5),
      say(700, "sim_metrics", "veamos los", false, ["veamos los números"]),
      say(1100, "sim_metrics", "veamos los números", true, ["veamos los números"]),
      anticipate(1400, "node_metrics", 0.82),
      pulse(1700, 0.1)
    ]
  },
  {
    id: "next-step",
    label: "Siguiente punto",
    timeline: [
      pulse(0, 0.4),
      say(300, "sim_next", "siguiente", false),
      say(800, "sim_next", "siguiente punto", true, ["siguiente punto"]),
      { atMs: 1100, action: { type: "propose_next_step" } },
      pulse(1400, 0.1)
    ]
  },
  {
    id: "qa-latency",
    label: "Pregunta sobre la latencia",
    timeline: [
      pulse(0, 0.4),
      say(300, "sim_qa", "¿y la latencia?", false),
      say(900, "sim_qa", "¿y la latencia cuánto es?", true),
      { atMs: 1200, action: { type: "propose", intent: { type: "show_qa", qaId: "qa_latency" } } },
      pulse(1500, 0.1)
    ]
  },
  {
    id: "undo",
    label: "Volver atrás",
    timeline: [
      pulse(0, 0.4),
      say(300, "sim_undo", "volver", false),
      say(700, "sim_undo", "volver atrás", true, ["volver atrás"]),
      { atMs: 900, action: { type: "event", event: { type: "UNDO_LAST_TRANSITION" } } },
      pulse(1200, 0.1)
    ]
  },
  {
    id: "negated",
    label: "Frase negada: no propone nada",
    timeline: [
      pulse(0, 0.4),
      say(300, "sim_neg", "aún no", false),
      say(700, "sim_neg", "aún no veamos los números", false, ["veamos los números"]),
      say(1200, "sim_neg", "aún no veamos los números", true, ["veamos los números"]),
      pulse(1500, 0.1)
    ]
  },
  {
    id: "corrected",
    label: "Candidato corregido",
    timeline: [
      pulse(0, 0.4),
      say(300, "sim_fix", "pasemos a la arquitectura", false),
      anticipate(600, "node_arch", 0.7),
      say(1300, "sim_fix", "perdón, mejor los números", false, ["los números"]),
      anticipate(1600, "node_metrics", 0.8),
      say(2000, "sim_fix", "perdón, mejor los números", true, ["los números"]),
      pulse(2300, 0.1)
    ]
  }
];

/** Returns a cancel function. */
export function runScenario(scenario: Scenario, emit: (action: SimulatedAction) => void): () => void {
  const timers = scenario.timeline.map(({ atMs, action }) => setTimeout(() => emit(action), atMs));
  return () => timers.forEach(clearTimeout);
}
