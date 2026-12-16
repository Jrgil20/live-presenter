import type { StateTransitionEvent } from "../contracts/events.js";
import type { Whitelist } from "../whitelist/whitelist.js";

export type TransitionTraceRecordResult =
  | { readonly recorded: true }
  | { readonly recorded: false; readonly reason: "INVALID_EVENT_TYPE" | "NOT_WHITELISTED" };

function isValidTransitionMs(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/**
 * R-SC-06 / R-CI-03: records ONLY executed, whitelisted `STATE_TRANSITION`
 * events (`GOTO_NODE`, `REVEAL_STEP`, `SHOW_QA_CARD`) in chronological order
 * and serializes them as a JSON array conforming to `ws-events.schema.json`.
 */
export class TransitionTrace {
  private readonly events: StateTransitionEvent[] = [];

  constructor(private readonly whitelist: Whitelist) {}

  get size(): number {
    return this.events.length;
  }

  record(event: StateTransitionEvent): TransitionTraceRecordResult {
    if (!isValidTransitionMs(event.transition_ms)) {
      return { recorded: false, reason: "INVALID_EVENT_TYPE" };
    }

    if (event.type === "GOTO_NODE") {
      if (!this.whitelist.hasNode(event.target_id)) {
        return { recorded: false, reason: "NOT_WHITELISTED" };
      }
      this.events.push({
        type: "GOTO_NODE",
        target_id: event.target_id,
        transition_ms: event.transition_ms
      });
      return { recorded: true };
    }

    if (event.type === "REVEAL_STEP") {
      if (!this.whitelist.hasStep(event.target_id, event.step_index)) {
        return { recorded: false, reason: "NOT_WHITELISTED" };
      }
      this.events.push({
        type: "REVEAL_STEP",
        target_id: event.target_id,
        step_index: event.step_index,
        transition_ms: event.transition_ms
      });
      return { recorded: true };
    }

    if (event.type === "SHOW_QA_CARD") {
      if (!this.whitelist.hasQaCard(event.target_id)) {
        return { recorded: false, reason: "NOT_WHITELISTED" };
      }
      this.events.push({
        type: "SHOW_QA_CARD",
        target_id: event.target_id,
        transition_ms: event.transition_ms
      });
      return { recorded: true };
    }

    return { recorded: false, reason: "INVALID_EVENT_TYPE" };
  }

  getEvents(): StateTransitionEvent[] {
    return this.events.map((event) => ({ ...event }));
  }

  toJSON(): StateTransitionEvent[] {
    return this.getEvents();
  }

  toJsonString(pretty = true): string {
    return JSON.stringify(this.events, null, pretty ? 2 : undefined);
  }

  clear(): void {
    this.events.length = 0;
  }
}
