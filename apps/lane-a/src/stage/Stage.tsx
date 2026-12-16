import { motion, useReducedMotion, useTransform, type MotionValue } from "framer-motion";
import { useEffect, useState } from "react";
import type { Manifest, ManifestNode, QaCard } from "../contracts";
import { QaCardContent, StepContent } from "../inventory/content";
import type { ConfirmedView } from "../types";
import { cameraTarget, EDGE_HEIGHT, edgeGeometry, edgeTransform, panelPose, useCamera } from "./camera";
import "./stage.css";

export interface StageProps {
  manifest: Manifest;
  view: ConfirmedView;
  /** 0..1 voice level, kept out of React state. */
  pulse: MotionValue<number>;
}

const W = 1920;
const H = 1080;
const STAGGER = 0.075;
const DIMMED = 0.22;
const INACTIVE = 0.08;

function useFitScale() {
  const read = () => Math.min(window.innerWidth / W, window.innerHeight / H);
  const [scale, setScale] = useState(read);
  useEffect(() => {
    const on = () => setScale(read());
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return scale;
}

interface PanelProps {
  node: ManifestNode;
  active: boolean;
  dimmed: boolean;
  stepIndex: number;
  reduced: boolean;
  pulse: MotionValue<number>;
}

function Panel({ node, active, dimmed, stepIndex, reduced, pulse }: PanelProps) {
  // `shown` counts revealed steps. Inactive panels keep their last state, so only the delta animates on arrival.
  const [state, setState] = useState({ shown: active ? stepIndex + 1 : 0, from: 0, active, arriving: false });
  if (active !== state.active || (active && state.shown !== stepIndex + 1)) {
    setState({
      shown: active ? stepIndex + 1 : state.shown,
      from: state.shown,
      active,
      arriving: active && !state.active
    });
  }
  const ring = useTransform(pulse, [0, 1], [0, 0.3]);
  const { x, y, z, rotateY } = panelPose(node.spatial);
  const opacity = active ? (dimmed ? DIMMED : 1) : INACTIVE;
  const hidden = active ? undefined : true;

  return (
    <motion.section
      className="stage-panel"
      aria-label={node.title}
      aria-hidden={hidden}
      inert={!active}
      style={{ x, y, z, rotateY }}
      initial={false}
      animate={{ opacity }}
      transition={{ duration: reduced ? 0.15 : 0.2 }}
    >
      {node.steps.map((step, i) => {
        const visible = i < state.shown;
        const delay = reduced || i < state.from ? 0 : (i - state.from) * STAGGER;
        return (
          <motion.div
            key={step.step_id}
            aria-hidden={visible ? undefined : true}
            // On arrival, steps left over from the last visit must not fade out in public.
            style={{ visibility: !visible && state.arriving ? "hidden" : "visible" }}
            initial={false}
            animate={{ opacity: visible ? 1 : 0, y: visible || reduced ? 0 : 16 }}
            transition={{ duration: reduced ? 0.15 : 0.2, delay }}
          >
            <StepContent step={step} />
          </motion.div>
        );
      })}
      {active && !reduced && <motion.div className="stage-pulse" data-pulse="" style={{ opacity: ring }} />}
    </motion.section>
  );
}

function Card({ card, shown, reduced }: { card: QaCard; shown: boolean; reduced: boolean }) {
  return (
    <motion.section
      className="stage-card"
      aria-label={card.card_payload.title}
      aria-hidden={shown ? undefined : true}
      inert={!shown}
      initial={false}
      animate={{ opacity: shown ? 1 : 0, y: shown || reduced ? 0 : 12 }}
      transition={{ duration: reduced ? 0.15 : shown ? 0.2 : 0.12 }}
    >
      <QaCardContent card={card} />
    </motion.section>
  );
}

export function Stage({ manifest, view, pulse }: StageProps) {
  const reduced = useReducedMotion() ?? false;
  const scale = useFitScale();
  const active = manifest.nodes.find((n) => n.topic_id === view.nodeId) ?? manifest.nodes[0];
  const camera = useCamera(active ? cameraTarget(active.spatial) : { x: 0, y: 0, z: 0, rotateY: 0 }, reduced);
  const byId = new Map(manifest.nodes.map((n) => [n.topic_id, n]));
  const edges = new Map<string, [ManifestNode, ManifestNode]>();
  for (const n of manifest.nodes) {
    for (const to of n.connected_to) {
      const m = byId.get(to);
      if (m) edges.set([n.topic_id, to].sort().join("|"), [n, m]);
    }
  }
  const dimmed = view.qaId !== null;

  return (
    <div className="stage-frame">
      <div className="stage-canvas" style={{ transform: `translate(-50%, -50%) scale(${scale})` }}>
        <motion.div className="stage-world" style={{ rotateY: camera.rotateY, transformStyle: "preserve-3d" }}>
          <motion.div className="stage-world" style={{ x: camera.x, y: camera.y, z: camera.z, left: 0, top: 0 }}>
            {[...edges.entries()].map(([key, [a, b]]) => {
              const g = edgeGeometry(a.spatial, b.spatial);
              return (
                <motion.svg
                  key={key}
                  className="stage-edge"
                  aria-hidden
                  width={g.length}
                  height={EDGE_HEIGHT}
                  style={{ transform: edgeTransform(g) }}
                  initial={false}
                  animate={{ opacity: dimmed ? DIMMED : 1 }}
                  transition={{ duration: reduced ? 0.15 : 0.2 }}
                >
                  <line x1={0} y1={EDGE_HEIGHT / 2} x2={g.length} y2={EDGE_HEIGHT / 2} />
                </motion.svg>
              );
            })}
            {manifest.nodes.map((node) => (
              <Panel
                key={node.topic_id}
                node={node}
                active={node === active}
                dimmed={dimmed}
                stepIndex={view.stepIndex}
                reduced={reduced}
                pulse={pulse}
              />
            ))}
          </motion.div>
        </motion.div>
        {manifest.qa_bank.map((card) => (
          <Card key={card.qa_id} card={card} shown={card.qa_id === view.qaId} reduced={reduced} />
        ))}
        <div className="stage-sr" role="status" aria-live="polite">
          {active?.title}
        </div>
      </div>
    </div>
  );
}
