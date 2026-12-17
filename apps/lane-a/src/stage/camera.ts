import { animate, useMotionValue } from "framer-motion";
import { useEffect } from "react";
import type { ManifestNode } from "../contracts";

type Spatial = ManifestNode["spatial"];

/** Manifest units to CSS px. Panels are 1600 px wide, so a unit of 2400 px leaves clear gaps. */
const UNIT_XY = 2400;
const UNIT_Z = 600;
/** Pushes edges behind the panels; their slope would otherwise cross the active one. */
const EDGE_BEHIND = 200;
export const EDGE_HEIGHT = 3;

export const SPRING = { type: "spring", stiffness: 120, damping: 20 } as const;

export interface Pose {
  x: number;
  y: number;
  z: number;
  /** Degrees, rotation about the vertical axis. The manifest's tilt_deg is read as this yaw. */
  rotateY: number;
}

/** Where a panel sits in the world. */
export const panelPose = (s: Spatial): Pose => ({
  x: s.x * UNIT_XY,
  y: s.y * UNIT_XY,
  z: s.z * UNIT_Z,
  rotateY: s.tilt_deg
});

/**
 * World transform that puts the panel centred, facing the viewer, at scale 1.
 * Applied as rotateY(rotateY) translate3d(x, y, z): it undoes the panel's translation and then its yaw.
 */
export const cameraTarget = (s: Spatial): Pose => {
  const p = panelPose(s);
  return { x: 0 - p.x, y: 0 - p.y, z: 0 - p.z, rotateY: 0 - p.rotateY };
};

/** Transform for a line that runs from a to b in world space, drawn on an element of width = length. */
export const edgeGeometry = (a: Spatial, b: Spatial) => {
  const p = panelPose(a);
  const q = panelPose(b);
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const dz = q.z - p.z;
  const length = Math.hypot(dx, dy, dz);
  return {
    length,
    x: (p.x + q.x) / 2,
    y: (p.y + q.y) / 2,
    z: (p.z + q.z) / 2 - EDGE_BEHIND,
    rotateZ: (Math.atan2(dy, dx) * 180) / Math.PI,
    rotateY: length === 0 ? 0 : (-Math.asin(dz / length) * 180) / Math.PI
  };
};

/** As a string because framer-motion always puts rotateY before rotateZ, which sends a sloped edge the wrong way. */
export const edgeTransform = (g: ReturnType<typeof edgeGeometry>): string =>
  `translate3d(${g.x - g.length / 2}px, ${g.y - EDGE_HEIGHT / 2}px, ${g.z}px) rotateZ(${g.rotateZ}deg) rotateY(${g.rotateY}deg)`;

/** One spring per axis. Retargeting starts from the live value and velocity. Reduced motion jumps. */
export function useCamera(target: Pose, reduced: boolean) {
  const x = useMotionValue(target.x);
  const y = useMotionValue(target.y);
  const z = useMotionValue(target.z);
  const rotateY = useMotionValue(target.rotateY);
  useEffect(() => {
    const pairs = [[x, target.x], [y, target.y], [z, target.z], [rotateY, target.rotateY]] as const;
    for (const [mv, to] of pairs) {
      if (reduced) mv.jump(to);
      else animate(mv, to, SPRING);
    }
  }, [target.x, target.y, target.z, target.rotateY, reduced, x, y, z, rotateY]);
  return { x, y, z, rotateY };
}
