import type { WsEvent } from "../contracts";
import type { ProposableIntent } from "../types";

/** `propose_next_step` is local: contract 0.2.0 cannot carry a step proposal. */
export type SimulatedAction =
  | { type: "event"; event: WsEvent }
  | { type: "propose"; intent: Exclude<ProposableIntent, { type: "reveal" }> }
  | { type: "propose_next_step" };

export interface Scenario {
  id: string;
  label: string;
  timeline: { atMs: number; action: SimulatedAction }[];
}

export const scenarios: Scenario[] = [];

/** Returns a cancel function. */
export function runScenario(_scenario: Scenario, _emit: (action: SimulatedAction) => void): () => void {
  throw new Error("not implemented");
}
