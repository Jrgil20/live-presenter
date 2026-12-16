import type { ActiveStateSyncEvent } from "../contracts/events.js";
import type { Whitelist } from "../whitelist/whitelist.js";

export type ActiveStateSyncResult =
  | { accepted: true; stateVersion: number }
  | { accepted: false; reason: "STALE_VERSION" | "NOT_WHITELISTED" };

/**
 * D-01/D-02: Lane A owns visual state; Lane B accepts only strictly newer,
 * whitelisted state snapshots.
 */
export class ActiveStateSyncTracker {
  private lastStateVersion = -1;

  constructor(private readonly whitelist: Whitelist) {}

  apply(event: ActiveStateSyncEvent): ActiveStateSyncResult {
    if (!Number.isInteger(event.state_version) || event.state_version <= this.lastStateVersion) {
      return { accepted: false, reason: "STALE_VERSION" };
    }
    if (!this.whitelist.hasNode(event.active_node_id)) {
      return { accepted: false, reason: "NOT_WHITELISTED" };
    }
    if (event.active_qa_id !== undefined && !this.whitelist.hasQaCard(event.active_qa_id)) {
      return { accepted: false, reason: "NOT_WHITELISTED" };
    }
    if (event.undo_node_id !== undefined && !this.whitelist.hasNode(event.undo_node_id)) {
      return { accepted: false, reason: "NOT_WHITELISTED" };
    }
    const activeNode = this.whitelist.getNode(event.active_node_id);
    if (
      activeNode === undefined ||
      !Number.isInteger(event.active_step_index) ||
      event.active_step_index < 0 ||
      event.active_step_index > activeNode.steps.length
    ) {
      return { accepted: false, reason: "NOT_WHITELISTED" };
    }
    this.lastStateVersion = event.state_version;
    return { accepted: true, stateVersion: event.state_version };
  }
}
