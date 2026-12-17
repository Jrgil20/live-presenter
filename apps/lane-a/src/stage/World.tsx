import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as T from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import type { ManifestNode } from "@live-presenter/contracts";
import type { Template } from "../templates";
import { compose, nodeKind, supportsSlots, type Composition } from "../templates/compositions";
import { disposeObject, group, material, mesh } from "../templates/geometry";
import type { HeroKind } from "../templates/types";
import { CHART, columnStep, type Column } from "./columns";
import { CAMERA_DISTANCE, edgePairs, FOV, PX, type FlightCamera, type Point } from "./flight";
import type { Reveal } from "./Slide";

interface SceneProps {
  nodes: ManifestNode[];
  positions: Map<string, Point>;
  reveals: Record<string, Reveal>;
  activeId: string;
  template: Template;
  flight: FlightCamera;
  reduced: boolean;
  onReady: () => void;
  onLoss: () => void;
}

const PARTICLES = 180;
/** Canvas px, measured from the top left corner, to station units. */
const unitX = (px: number) => (px - 960) / PX;
const unitY = (px: number) => (540 - px) / PX;

function edgeTube(p: Point, q: Point, network: Template["network"]) {
  const points = [
    new T.Vector3(p.x - 7, p.y - 5.8, p.z - 2),
    new T.Vector3(p.x + 7, p.y - 6.2, p.z - 5),
    new T.Vector3(q.x - 5, q.y + 6.2, q.z - 7),
    new T.Vector3(q.x + 7, q.y + 6, q.z - 2)
  ];
  if (network !== "steps") return new T.TubeGeometry(new T.CatmullRomCurve3(points), 70, network === "thread" ? 0.018 : 0.035, 6, false);
  const path = new T.CurvePath<T.Vector3>();
  points.slice(1).forEach((end, i) => {
    const start = points[i]!;
    const corner = new T.Vector3(end.x, start.y, start.z);
    path.add(new T.LineCurve3(start, corner));
    path.add(new T.LineCurve3(corner, end));
  });
  return new T.TubeGeometry(path, 70, 0.08, 6, false);
}

/** Stable pseudo-random numbers: the background is the same in rehearsal and on stage. */
const scatter = (n: number) => {
  const v = Math.sin(n * 127.1 + 7) * 43758.5453;
  return v - Math.floor(v);
};

function Network({ nodes, positions, template, flight }: Pick<SceneProps, "nodes" | "positions" | "template" | "flight">) {
  const particles = useRef<T.InstancedMesh>(null);
  const materials = useRef<(T.MeshBasicMaterial | null)[]>([]);
  const pairs = useMemo(() => edgePairs(nodes), [nodes]);
  const tubes = useMemo(
    () => pairs.map(([a, b]) => edgeTube(positions.get(a)!, positions.get(b)!, template.network)),
    [pairs, positions, template.network]
  );
  useEffect(() => () => tubes.forEach((g) => g.dispose()), [tubes]);
  useEffect(() => {
    const field = particles.current;
    if (!field) return;
    const xs = [...positions.values()].map((p) => p.x);
    const left = Math.min(...xs) - 12;
    const width = Math.max(...xs) + 12 - left;
    const dummy = new T.Object3D();
    for (let i = 0; i < PARTICLES; i++) {
      dummy.position.set(left + scatter(i + 1) * width, scatter(i + 81) * 24 - 12, -4 - scatter(i + 141) * 15);
      dummy.scale.setScalar(i % 7 === 0 ? 0.045 : 0.02);
      dummy.updateMatrix();
      field.setMatrixAt(i, dummy.matrix);
    }
    field.instanceMatrix.needsUpdate = true;
  }, [positions]);
  useFrame(() => {
    materials.current.forEach((m, i) => {
      const pair = pairs[i];
      if (!m || !pair) return;
      const travelled = pair.includes(flight.from) && pair.includes(flight.target);
      m.opacity = flight.flying ? (travelled ? 0.8 : 0.12) : 0;
    });
  });
  return (
    <>
      {tubes.map((geometry, i) => (
        <mesh key={i} geometry={geometry} dispose={null}>
          <meshBasicMaterial ref={(m) => void (materials.current[i] = m)} color={template.accent} transparent opacity={0} />
        </mesh>
      ))}
      <instancedMesh ref={particles} args={[undefined, undefined, PARTICLES]} frustumCulled={false}>
        <sphereGeometry args={[1, 6, 6]} />
        <meshBasicMaterial color={template.accent} transparent opacity={0.22} />
      </instancedMesh>
    </>
  );
}

function Hero({ kind, template, still }: { kind: HeroKind; template: Template; still: boolean }) {
  const ref = useRef<T.Group>(null);
  const object = useMemo(() => template.createHero(kind, template), [kind, template]);
  useEffect(() => () => disposeObject(object), [object]);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    ref.current.rotation.y = still ? 0 : Math.sin(clock.elapsedTime * 0.32) * template.motion.rotation;
    ref.current.position.y = still ? 0 : Math.sin(clock.elapsedTime * 0.5) * template.motion.drift;
  });
  return (
    <group ref={ref}>
      <primitive object={object} dispose={null} />
    </group>
  );
}

function Bars({ columns, template, slot }: { columns: Column[]; template: Template; slot: Composition["chart"] }) {
  const object = useMemo(() => {
    const floor = unitY(slot.y + CHART.baseline);
    const result = group();
    columns.forEach((c, i) => {
      const height = Math.max(c.height / PX, 0.01);
      const bar = mesh(
        new T.BoxGeometry(CHART.barWidth / PX, height, 0.65),
        material(template, i % 2 ? template.metal : template.secondary),
        [unitX(slot.x + c.x), floor + height / 2, -0.325]
      );
      result.add(bar);
    });
    const base = new T.BoxGeometry(CHART.width / PX, 0.025, 0.8);
    result.add(mesh(base, material(template, template.accent), [unitX(slot.x + CHART.width / 2), floor - 0.015, -0.4]));
    return result;
  }, [columns, template, slot.x, slot.y]);
  useEffect(() => () => disposeObject(object), [object]);
  return <primitive object={object} dispose={null} />;
}

type StationProps = Pick<SceneProps, "template" | "flight" | "reduced"> & { node: ManifestNode; at: Point; active: boolean; shown: number };

function Station({ node, at, active, shown, template, flight, reduced }: StationProps) {
  const content = useRef<T.Group>(null);
  const kind = nodeKind(node);
  const { hero, chart } = compose(template.composition, kind);
  const step = useMemo(() => columnStep(node), [node]);
  const x = unitX(hero[0]);
  useFrame(() => {
    if (content.current) content.current.visible = active || flight.flying;
  });
  return (
    <group position={[at.x, at.y, at.z]}>
      {/* Outside the hidden group: changing the number of lights recompiles every material mid-flight. */}
      <pointLight position={[x, 4, 4]} intensity={22} color={template.light} distance={18} />
      {supportsSlots(node.steps) && (
        <group ref={content}>
          {step && shown > step.index ? (
            <Bars columns={step.columns} template={template} slot={chart} />
          ) : (
            <group position={[x, unitY(hero[1]), -0.8]} scale={hero[2] * (template.heroScale ?? 1)}>
              <Hero kind={kind} template={template} still={reduced || !active} />
            </group>
          )}
        </group>
      )}
    </group>
  );
}

function Scene({ nodes, positions, reveals, activeId, template, flight, reduced, onReady, onLoss }: SceneProps) {
  const { gl, scene, camera } = useThree();
  useEffect(() => {
    const pmrem = new T.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const target = pmrem.fromScene(room, 0.04);
    scene.environment = target.texture;
    const lost = (event: Event) => {
      event.preventDefault();
      onLoss();
    };
    gl.domElement.addEventListener("webglcontextlost", lost);
    return () => {
      gl.domElement.removeEventListener("webglcontextlost", lost);
      scene.environment = null;
      target.dispose();
      room.dispose();
      pmrem.dispose();
    };
  }, [gl, scene, onLoss]);
  // Draws every topic once. Compiling alone is not enough: buffers load on first sight and stall the first jump (R-UI-06).
  useEffect(() => {
    const look = ({ x, y }: Point, z: number) => {
      camera.position.set(x, y, z);
      camera.updateMatrixWorld();
      gl.render(scene, camera);
    };
    scene.traverse((object) => void (object.visible = true));
    positions.forEach((p) => look(p, p.z + CAMERA_DISTANCE));
    look({ x: flight.x.value, y: flight.y.value, z: 0 }, flight.z.value);
    onReady();
  }, [gl, scene, camera, positions, flight, template, onReady]);
  useFrame(() => {
    camera.position.set(flight.x.value, flight.y.value, flight.z.value);
    camera.rotation.set(0, 0, 0);
    camera.updateMatrixWorld();
  });
  return (
    <>
      <ambientLight intensity={0.55} />
      <directionalLight position={[-8, 9, 12]} intensity={template.lightIntensity} color={template.light} />
      <Network nodes={nodes} positions={positions} template={template} flight={flight} />
      {nodes.map((node) => (
        <Station
          key={node.topic_id}
          node={node}
          at={positions.get(node.topic_id)!}
          active={node.topic_id === activeId}
          shown={reveals[node.topic_id]?.shown ?? 0}
          template={template}
          flight={flight}
          reduced={reduced}
        />
      ))}
    </>
  );
}

/** Objects only. Every word stays in HTML, so losing this layer loses no content. */
export default function World(props: SceneProps) {
  const { x, y, z } = props.flight;
  return (
    <Canvas
      dpr={[1, 1.5]}
      camera={{ fov: FOV, near: 0.1, far: 200, position: [x.value, y.value, z.value] }}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
    >
      <Scene {...props} />
    </Canvas>
  );
}

