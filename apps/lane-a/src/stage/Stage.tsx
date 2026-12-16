import type { MotionValue } from "framer-motion";
import type { Manifest } from "../contracts";
import type { ConfirmedView } from "../types";

export interface StageProps {
  manifest: Manifest;
  view: ConfirmedView;
  /** 0..1 voice level, kept out of React state. */
  pulse: MotionValue<number>;
}

export function Stage(_props: StageProps) {
  return null;
}
