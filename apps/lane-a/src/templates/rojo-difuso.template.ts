import * as T from "three";
import { group, material, mesh, ring } from "./geometry";
import type { Template } from "./types";

export default {
  order: 3,
  id: "rojo-difuso",
  name: "Rojo difuso",
  composition: "quiet",
  bg: "#580c0d",
  background:
    "radial-gradient(ellipse at 99% 18%,#fff4df 0%,#de9277 8%,#ae2c20 24%,transparent 53%),radial-gradient(ellipse at 6% 107%,#8d201c,transparent 60%),#500b0d",
  ink: "#fff7ed",
  muted: "#ffe3d7",
  accent: "#ffe3d7",
  panel: "#5e1415",
  metal: "#921e18",
  secondary: "#f3c7ad",
  roughness: 0.85,
  metalness: 0.08,
  light: "#ffd8be",
  lightIntensity: 1.4,
  font: "manrope",
  display: "manrope",
  weight: 400,
  panelStyle: "rule",
  network: "line",
  motion: { drift: 0.012, rotation: 0.012 },
  createHero(kind, t) {
    const m = material(t);
    const cream = material(t, t.secondary);
    if (kind === "problem")
      return group(
        mesh(ring(2.3, 2.3, 0.7, 0.2), m, [0, 0, 0], [0.1, -0.4, 0]),
        mesh(new T.SphereGeometry(0.7, 32, 24), cream, [-1.2, -2.5, 0.8])
      );
    if (kind === "metrics")
      return group(
        mesh(new T.CapsuleGeometry(0.65, 3.2, 8, 32), m, [0, 0, 0], [0, 0, -0.4]),
        mesh(new T.CapsuleGeometry(0.65, 2, 8, 32), cream, [1.7, 0.4, -0.4], [0, 0, -0.4])
      );
    return group(
      mesh(ring(2.8, 3.4, 0.83, 0.16), m, [0, 0, 0], [0.2, -0.45, -0.2]),
      mesh(new T.SphereGeometry(2, 64, 40), m, [1, 0.8, -0.6], [0, 0.4, 0], [1, 1.25, 0.18]),
      mesh(new T.TorusGeometry(2.8, 0.025, 10, 100), cream, [0, 0, 0.05], [0.2, -0.45, -0.2], [1, 1.22, 1])
    );
  }
} satisfies Template;
