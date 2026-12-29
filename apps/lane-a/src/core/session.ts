import type { ActiveStateSyncEvent, StateTransitionEvent, Whitelist } from "@live-presenter/contracts";
import type { ApplyResult, Blacklist, ConfirmedView, Intent, RejectReason, Session, ViewSnapshot } from "../types";

export const TRANSITION_MS = 450;
export const COOLDOWN_MS = 1_200;
export const BLACKLIST_MS = 9_000;

/** `restored`, `history` and `blacklist` were saved together and already passed validation. */
export function createSession(
  firstNodeId: string,
  now: number,
  restored?: ConfirmedView | null,
  history: ViewSnapshot[] = [],
  blacklist: Blacklist | null = null
): Session {
  const view: ConfirmedView = restored
    ? { ...restored, stateVersion: Math.max(now, restored.stateVersion + 1), undoNodeId: null }
    : { stateVersion: now, nodeId: firstNodeId, stepIndex: 0, qaId: null, pinned: false, undoNodeId: null };
  return { view, history: restored ? history : [], blacklist: restored ? blacklist : null, cooldownUntil: 0, trace: [] };
}

/** Same content under a newer version, so the stage prefers it over what another HUD sent. */
export function renewVersion(session: Session, now: number): Session {
  return { ...session, view: { ...session.view, stateVersion: Math.max(now, session.view.stateVersion + 1) } };
}

const snap = (v: ConfirmedView): ViewSnapshot => ({ nodeId: v.nodeId, stepIndex: v.stepIndex, qaId: v.qaId });
const same = (a: ViewSnapshot, b: ViewSnapshot) => a.nodeId === b.nodeId && a.stepIndex === b.stepIndex && a.qaId === b.qaId;

const reject = (session: Session, reason: RejectReason): ApplyResult => ({ ok: false, session, reason });

export function applyIntent(session: Session, intent: Intent, whitelist: Whitelist, now: number): ApplyResult {
  const { view } = session;

  // Every accepted change: version +1 and undoNodeId cleared, unless the case overrides.
  const accept = (
    patch: Partial<ConfirmedView>,
    extra: Partial<Session> & { event?: StateTransitionEvent; push?: boolean } = {}
  ): ApplyResult => {
    const { event, push, ...rest } = extra;
    return {
      ok: true,
      session: {
        ...session,
        view: { ...view, undoNodeId: null, ...patch, stateVersion: view.stateVersion + 1 },
        history: push ? [...session.history, snap(view)] : session.history,
        trace: event ? [...session.trace, event] : session.trace,
        cooldownUntil: event ? now + TRANSITION_MS + COOLDOWN_MS : session.cooldownUntil,
        ...rest
      }
    };
  };

  switch (intent.type) {
    case "goto": {
      if (!whitelist.hasNode(intent.nodeId)) return reject(session, "not_whitelisted");
      const sameNode = intent.nodeId === view.nodeId;
      if (sameNode && view.qaId === null) return reject(session, "no_change");
      return accept(
        { nodeId: intent.nodeId, stepIndex: sameNode ? view.stepIndex : 0, qaId: null, pinned: false },
        { push: true, event: { type: "GOTO_NODE", target_id: intent.nodeId, transition_ms: TRANSITION_MS } }
      );
    }
    case "reveal": {
      if (!whitelist.hasStep(intent.nodeId, intent.stepIndex)) return reject(session, "not_whitelisted");
      if (intent.nodeId !== view.nodeId) return reject(session, "inactive_node");
      if (view.qaId !== null) return reject(session, "qa_open");
      if (intent.stepIndex <= view.stepIndex) return reject(session, "no_change");
      return accept(
        { stepIndex: intent.stepIndex },
        {
          push: true,
          event: { type: "REVEAL_STEP", target_id: intent.nodeId, step_index: intent.stepIndex, transition_ms: TRANSITION_MS }
        }
      );
    }
    case "show_qa": {
      if (!whitelist.hasQaCard(intent.qaId)) return reject(session, "not_whitelisted");
      if (intent.qaId === view.qaId) return reject(session, "no_change");
      return accept(
        { qaId: intent.qaId },
        { push: true, event: { type: "SHOW_QA_CARD", target_id: intent.qaId, transition_ms: TRANSITION_MS } }
      );
    }
    case "dismiss_qa":
      // No history entry: the snapshot before the card is already on the stack.
      return view.qaId === null ? reject(session, "no_change") : accept({ qaId: null });
    case "toggle_pin":
      return accept({ pinned: !view.pinned });
    case "undo": {
      const history = [...session.history];
      let target: ViewSnapshot | undefined;
      while ((target = history.pop()) && same(target, snap(view)));
      if (!target) return reject(session, "nothing_to_undo");
      const left = target.nodeId !== view.nodeId;
      return accept(
        { ...target, pinned: false, undoNodeId: left ? view.nodeId : null },
        { history, blacklist: left ? { nodeId: view.nodeId, until: now + BLACKLIST_MS } : session.blacklist }
      );
    }
  }
}

export function toActiveStateSync(view: ConfirmedView): ActiveStateSyncEvent {
  return {
    type: "ACTIVE_STATE_SYNC",
    state_version: view.stateVersion,
    active_node_id: view.nodeId,
    // The contract counts revealed steps; the view keeps the last position.
    active_step_index: view.stepIndex + 1,
    ...(view.qaId !== null && { active_qa_id: view.qaId }),
    pinned: view.pinned,
    ...(view.undoNodeId !== null && { undo_node_id: view.undoNodeId })
  };
}
