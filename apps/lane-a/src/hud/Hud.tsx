import type { Manifest } from "../contracts";
import type { HudActions, LinkStatus, Mode, Proposal, Session, TranscriptSegment } from "../types";

export interface HudProps {
  manifest: Manifest;
  session: Session;
  proposal: Proposal | null;
  mode: Mode;
  segments: TranscriptSegment[];
  listening: boolean;
  link: LinkStatus;
  /** Last rejected or ignored input, in Spanish. */
  notice: string | null;
  scenarios: { id: string; label: string }[];
  actions: HudActions;
}

export function Hud(_props: HudProps) {
  return null;
}
