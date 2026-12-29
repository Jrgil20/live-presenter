import { useMotionValue } from "framer-motion";
import { useEffect, useState } from "react";
import { openStageChannel } from "../core/window-sync";
import { manifest, whitelist } from "../manifest";
import { Stage } from "../stage/Stage";
import { StageWaiting } from "../stage/StageWaiting";
import { defaultTemplate, findTemplate } from "../templates";
import type { ConfirmedView } from "../types";

/** Waits until the HUD sends a confirmed view. From then on only the stage is mounted. */
export function StageWindow() {
  const [view, setView] = useState<ConfirmedView | null>(null);
  const [template, setTemplate] = useState(defaultTemplate);
  const pulse = useMotionValue(0);
  useEffect(
    () =>
      openStageChannel(whitelist, {
        onView: setView,
        onPulse: (level) => pulse.set(level),
        onTemplate: (id) => setTemplate((current) => findTemplate(id) ?? current)
      }),
    [pulse]
  );
  return view ? <Stage manifest={manifest} view={view} template={template} pulse={pulse} /> : <StageWaiting />;
}
