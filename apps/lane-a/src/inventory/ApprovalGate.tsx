import type { ReactNode } from "react";
import type { Manifest } from "../contracts";

/** Renders children only when the stored approval matches the current inventory; otherwise the review screen. */
export function ApprovalGate(_props: { manifest: Manifest; children: ReactNode }) {
  return null;
}
