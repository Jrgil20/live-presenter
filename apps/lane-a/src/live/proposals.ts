import type { Whitelist } from "../contracts";
import type { Mode, ProposableIntent, Proposal, Session } from "../types";

export const COUNTDOWN_MS = 400;

export interface ProposeContext {
  session: Session;
  whitelist: Whitelist;
  mode: Mode;
  now: number;
  newId(): string;
}

/** Returns the proposal to keep: a new one, the refreshed current one, or `current` unchanged when the input is dropped. */
export function propose(
  _current: Proposal | null,
  _intent: ProposableIntent,
  _confidence: number | null,
  _context: ProposeContext
): Proposal | null {
  throw new Error("not implemented");
}

/** The intent to apply, or null when the id is not current or the view changed since. */
export function acceptProposal(_current: Proposal | null, _id: string, _session: Session): ProposableIntent | null {
  throw new Error("not implemented");
}
