import * as T from "three";
import { group, material, mesh, ring, star } from "./geometry";
import type { Template } from "./types";

export default {
  order: 12,
  id: "retro",
  name: "Retro",
  composition: "collage",
  bg: "#f1ddae",
  background: "linear-gradient(90deg,transparent 68%,#dca734 68%),#f1ddae",
  ink: "#30231b",
  muted: "#4a3324",
  accent: "#6e221b",
  panel: "#f7e8c6",
  metal: "#c74c35",
  secondary: "#254837",
  roughness: 0.82,
  metalness: 0.02,
  light: "#fff2d8",
  lightIntensity: 1.7,
  font: "archivo",
  display: "fraunces",
  weight: 850,
  panelStyle: "block",
  network: "line",
  motion: { drift: 0.015, rotation: 0.025 },
  createHero(kind, t) {
    const red = material(t),
      green = material(t, t.secondary),
      pink = material(t, "#e6a5b7");
    if (kind === "metrics")
      return group(
        mesh(star(12, 2.7, 1.65, 0.35), red, [0, 0, 0], [0, 0.2, 0.08]),
        mesh(new T.CylinderGeometry(0.85, 0.85, 0.3, 48), green, [0, 0, 0.6], [Math.PI / 2, 0, 0])
      );
    if (kind === "problem")
      return group(
        mesh(ring(2.2, 2.7, 0.6, 0.35), green, [-0.4, 0, 0], [0, 0.1, 0.15]),
        mesh(star(6, 1.6, 0.8, 0.3), pink, [1.8, 1.8, 0.6], [0, 0, 0.2])
      );
    return group(
      mesh(ring(2.2, 2.8, 0.6, 0.5), red, [-0.6, -0.1, 0], [0.08, -0.2, -0.1]),
      mesh(new T.CylinderGeometry(1.65, 1.65, 0.45, 64), pink, [1.5, 2, 0.4], [Math.PI / 2, 0, 0]),
      mesh(star(9, 1.7, 0.85, 0.4), green, [1.7, -2, 1], [0, -0.2, 0.2])
    );
  }
} satisfies Template;
