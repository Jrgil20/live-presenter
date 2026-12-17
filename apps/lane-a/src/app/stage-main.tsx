import { useMotionValue } from "framer-motion";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { openStageChannel } from "../core/window-sync";
import { manifest, whitelist } from "../manifest";
import { Stage } from "../stage/Stage";
import "../tokens.css";
import type { ConfirmedView } from "../types";

/** Blank until the HUD sends a confirmed view. */
function StageWindow() {
  const [view, setView] = useState<ConfirmedView | null>(null);
  const pulse = useMotionValue(0);
  useEffect(
    () => openStageChannel(whitelist, { onView: setView, onPulse: (level) => pulse.set(level) }),
    [pulse]
  );
  return view && <Stage manifest={manifest} view={view} pulse={pulse} />;
}

createRoot(document.getElementById("root")!).render(<StageWindow />);
