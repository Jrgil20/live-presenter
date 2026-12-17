import type { Whitelist } from "@live-presenter/contracts";
import type { Mode, ProposableIntent, Proposal, Session } from "../types";

export const COUNTDOWN_MS = 400;

export interface ProposeContext {
  session: Session;
  whitelist: Whitelist;
  mode: Mode;
  now: number;
  newId(): string;
}

const sameTarget = (a: ProposableIntent, b: ProposableIntent): boolean => {
  switch (a.type) {
    case "goto":
      return b.type === "goto" && a.nodeId === b.nodeId;
    case "reveal":
      return b.type === "reveal" && a.nodeId === b.nodeId && a.stepIndex === b.stepIndex;
    case "show_qa":
      return b.type === "show_qa" && a.qaId === b.qaId;
  }
};

/** Whether the intent could change the view right now, under every gate in the spec. */
function allowed(intent: ProposableIntent, { session, whitelist, now }: ProposeContext): boolean {
  const { view, blacklist, cooldownUntil } = session;
  if (now < cooldownUntil) return false;
  switch (intent.type) {
    case "goto":
      return (
        whitelist.hasNode(intent.nodeId) &&
        intent.nodeId !== view.nodeId &&
        !view.pinned &&
        !(blacklist?.nodeId === intent.nodeId && now < blacklist.until)
      );
    case "reveal":
      return (
        intent.nodeId === view.nodeId &&
        view.qaId === null &&
        intent.stepIndex > view.stepIndex &&
        whitelist.hasStep(intent.nodeId, intent.stepIndex)
      );
    case "show_qa":
      return whitelist.hasQaCard(intent.qaId) && intent.qaId !== view.qaId;
  }
}

/** Returns the proposal to keep: a new one, the refreshed current one, or `current` unchanged when the input is dropped. */
export function propose(
  current: Proposal | null,
  intent: ProposableIntent,
  confidence: number | null,
  context: ProposeContext
): Proposal | null {
  if (!allowed(intent, context)) return current;
  const { view } = context.session;
  if (current && current.stateVersion === view.stateVersion && sameTarget(current.intent, intent)) {
    return { ...current, confidence };
  }
  const next = intent.type === "reveal" && intent.stepIndex === view.stepIndex + 1;
  return {
    id: context.newId(),
    intent,
    confidence,
    stateVersion: view.stateVersion,
    countdownEndsAt: context.mode === "guided" && next ? context.now + COUNTDOWN_MS : null
  };
}

/** The intent to apply, or null when the id is not current or the view changed since. */
export function acceptProposal(current: Proposal | null, id: string, session: Session): ProposableIntent | null {
  return current && current.id === id && current.stateVersion === session.view.stateVersion ? current.intent : null;
}
