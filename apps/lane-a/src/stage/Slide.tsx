import { motion, useReducedMotion } from "framer-motion";
import type { CSSProperties } from "react";
import type { ManifestNode, ManifestStep } from "@live-presenter/contracts";
import { readChart, StepContent } from "../inventory/content";
import type { Template } from "../templates";
import { compose, nodeKind, slotFor, supportsSlots } from "../templates/compositions";
import { CHART, chartColumns } from "./columns";

const STAGGER = 0.075;

export interface Reveal {
  /** Number of visible steps. */
  shown: number;
  /** Visible steps before the last change; only the ones after it animate in turn. */
  from: number;
  arriving: boolean;
}

/** Labels for the WebGL bars. The flat version draws its own bars. */
function StageStep({ step }: { step: ManifestStep }) {
  const chart = step.component_type === "micro_3d_chart" ? readChart(step.payload) : null;
  const columns = chartColumns(chart);
  if (!chart || !columns) return <StepContent step={step} />;
  return (
    <figure className="columns">
      <figcaption>{chart.title}</figcaption>
      {columns.map((c) => (
        <div key={c.label} className="column" style={{ left: c.x, top: CHART.baseline, width: CHART.width / columns.length - 8 }}>
          <strong style={{ bottom: `calc(100% + ${c.height + 18}px)` }}>
            {c.value}
            <small>{chart.unit}</small>
          </strong>
          <div className="flat-bar" style={{ height: c.height, width: CHART.barWidth }} />
          <span>{c.label}</span>
        </div>
      ))}
    </figure>
  );
}

export function Slide({ node, reveal, template }: { node: ManifestNode; reveal: Reveal; template: Template }) {
  const reduced = useReducedMotion() ?? false;
  const kind = nodeKind(node);
  const layout = compose(template.composition, kind);
  const slots = supportsSlots(node.steps);

  return (
    <div className={`slide ${slots ? `slots ${kind}` : "stacked"}`} style={{ "--title-size": `${layout.titleSize}px` } as CSSProperties}>
      {node.steps.map((step, i) => {
        const visible = i < reveal.shown;
        const { x, y, width } = slotFor(layout, step, i);
        return (
          <motion.div
            key={step.step_id}
            className={`step step-${i}`}
            aria-hidden={visible ? undefined : true}
            style={{
              ...(slots && { left: x, top: y, width }),
              // On arrival, steps left over from the last visit must not fade out in public.
              visibility: !visible && reveal.arriving ? "hidden" : "visible"
            }}
            initial={false}
            animate={{ opacity: visible ? 1 : 0, y: visible || reduced ? 0 : 18 }}
            transition={{ duration: reduced ? 0.15 : 0.2, delay: reduced || i < reveal.from ? 0 : Math.max(0, i - reveal.from) * STAGGER }}
          >
            <StageStep step={step} />
          </motion.div>
        );
      })}
    </div>
  );
}
