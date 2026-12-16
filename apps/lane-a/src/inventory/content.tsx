import type { ManifestStep, QaCard } from "../contracts";

/** Pre-approved content, rendered as is. Inherits colour from its container. No entrance animation: the stage owns motion. */
export function StepContent(_props: { step: ManifestStep }) {
  return null;
}

export function QaCardContent(_props: { card: QaCard }) {
  return null;
}
