import { motion, useAnimationFrame, useReducedMotion, useTransform, type MotionValue } from "framer-motion";
import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Manifest, QaCard } from "@live-presenter/contracts";
import { QaCardContent } from "../inventory/content";
import type { Template } from "../templates";
import { FONTS } from "../templates/fonts";
import type { ConfirmedView } from "../types";
import { CAMERA_DISTANCE, FlightCamera, PX, stationPositions, type Point } from "./flight";
import { Slide, type Reveal } from "./Slide";
import "./stage.css";

const World = lazy(() => import("./World"));

export interface StageProps {
  manifest: Manifest;
  view: ConfirmedView;
  template: Template;
  /** 0..1 voice level, kept out of React state. */
  pulse: MotionValue<number>;
}

const W = 1920;
const H = 1080;
const NOTHING_SHOWN: Reveal = { shown: 0, from: 0, arriving: false };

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

/** Topics left behind keep their last state, so nothing changes on them while the camera flies away. */
function useReveals({ nodeId, stepIndex }: ConfirmedView): Record<string, Reveal> {
  const [state, setState] = useState({
    nodeId,
    stepIndex,
    reveals: { [nodeId]: { shown: stepIndex + 1, from: 0, arriving: false } } as Record<string, Reveal>
  });
  if (state.nodeId === nodeId && state.stepIndex === stepIndex) return state.reveals;
  const reveals = {
    ...state.reveals,
    [nodeId]: { shown: stepIndex + 1, from: state.reveals[nodeId]?.shown ?? 0, arriving: state.nodeId !== nodeId }
  };
  setState({ nodeId, stepIndex, reveals });
  return reveals;
}

function hasWebGL(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return gl !== null && gl !== undefined;
  } catch {
    return false;
  }
}

/** A WebGL failure must never take the text down with it. */
class WorldBoundary extends Component<{ children: ReactNode; onLoss: () => void }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch() {
    this.props.onLoss();
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

function Card({ card, shown, reduced }: { card: QaCard; shown: boolean; reduced: boolean }) {
  return (
    <motion.section
      className="stage-card"
      aria-label={card.card_payload.title}
      aria-hidden={shown ? undefined : true}
      inert={!shown}
      initial={false}
      animate={{ opacity: shown ? 1 : 0, y: shown || reduced ? 0 : 24 }}
      transition={{ duration: reduced ? 0.15 : shown ? 0.2 : 0.12 }}
    >
      <QaCardContent card={card} />
    </motion.section>
  );
}

const worldTransform = (x: number, y: number, z: number) => `translate3d(${-x * PX}px, ${y * PX}px, ${(CAMERA_DISTANCE - z) * PX}px)`;

export function Stage({ manifest, view, template, pulse }: StageProps) {
  const reduced = useReducedMotion() ?? false;
  const scale = useFitScale();
  const reveals = useReveals(view);
  const [webgl, setWebgl] = useState<"loading" | "ready" | "off">(() => (hasWebGL() ? "loading" : "off"));
  const onReady = useCallback(() => setWebgl("ready"), []);
  const onLoss = useCallback(() => setWebgl("off"), []);

  const positions = useMemo(() => stationPositions(manifest.nodes), [manifest]);
  const activeId = positions.has(view.nodeId) ? view.nodeId : manifest.nodes[0]!.topic_id;
  const active = manifest.nodes.find((n) => n.topic_id === activeId)!;
  const at = positions.get(activeId) as Point;
  const [flight] = useState(() => new FlightCamera(activeId, at));
  // Rendered once. Later positions come from the animation loop, or React would cut to the new topic for one frame.
  const [initialTransform] = useState(() => worldTransform(at.x, at.y, at.z + CAMERA_DISTANCE));
  const world = useRef<HTMLDivElement>(null);
  useEffect(() => flight.go(activeId, at), [flight, activeId, at]);
  // The only clock: WebGL reads the same camera, so text and objects never drift apart.
  useAnimationFrame((_, delta) => {
    flight.tick(delta / 1000, reduced);
    if (world.current) world.current.style.transform = worldTransform(flight.x.value, flight.y.value, flight.z.value);
  });

  const glow = useTransform(pulse, [0, 1], [0, 0.5]);
  const flat = webgl !== "ready";
  const display = FONTS[template.display];
  const style = {
    "--bg": template.bg,
    "--background": template.background,
    "--ink": template.ink,
    "--muted": template.muted,
    "--accent": template.accent,
    "--panel": template.panel,
    "--text": FONTS[template.font].family,
    "--display": display.family,
    "--display-style": display.style,
    "--weight": template.weight,
    transform: `translate(-50%, -50%) scale(${scale})`
  } as CSSProperties;
  const state = `${flat ? "flat" : ""} ${view.qaId ? "card-open" : ""} ${reduced ? "reduced" : ""}`;

  return (
    <div className="stage-frame" style={{ background: template.bg }}>
      <div
        className={`stage-canvas ${template.id} layout-${template.composition} panel-${template.panelStyle} ${state}`}
        data-template={template.id}
        style={style}
      >
        <div className="backdrop" />
        {webgl !== "off" && (
          <div className="webgl" aria-hidden>
            <WorldBoundary onLoss={onLoss}>
              <Suspense fallback={null}>
                <World
                  nodes={manifest.nodes}
                  positions={positions}
                  reveals={reveals}
                  activeId={activeId}
                  template={template}
                  flight={flight}
                  reduced={reduced}
                  onReady={onReady}
                  onLoss={onLoss}
                />
              </Suspense>
            </WorldBoundary>
          </div>
        )}
        <div className="text-layer">
          <div className="stage-world" ref={world} style={{ transform: initialTransform }}>
            {manifest.nodes.map((node) => {
              const p = positions.get(node.topic_id) as Point;
              const current = node.topic_id === activeId;
              return (
                <section
                  key={node.topic_id}
                  className={`station ${current ? "active" : ""}`}
                  aria-label={node.title}
                  aria-hidden={current ? undefined : true}
                  inert={!current}
                  style={{ transform: `translate3d(${p.x * PX}px, ${-p.y * PX}px, ${p.z * PX}px)` }}
                >
                  <Slide node={node} reveal={reveals[node.topic_id] ?? NOTHING_SHOWN} template={template} />
                </section>
              );
            })}
          </div>
        </div>
        {!reduced && <motion.div className="stage-pulse" data-pulse="" style={{ opacity: glow }} />}
        {manifest.qa_bank.map((card) => (
          <Card key={card.qa_id} card={card} shown={card.qa_id === view.qaId} reduced={reduced} />
        ))}
        <div className="stage-sr" role="status" aria-live="polite">
          {active.title}
        </div>
      </div>
    </div>
  );
}
