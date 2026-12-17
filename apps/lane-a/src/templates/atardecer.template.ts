import * as T from "three";
import { extrude, group, material, mesh, ring } from "./geometry";
import type { Template } from "./types";

export default {
  order: 6,
  id: "atardecer",
  name: "Atardecer",
  composition: "split",
  bg: "#461324",
  background:
    "linear-gradient(90deg,#461324 0%,#461324 49%,transparent 49%),radial-gradient(ellipse at 80% 16%,#f4b467,#d26436 42%,#812b36 100%)",
  ink: "#fff3e3",
  muted: "#ffe0cc",
  accent: "#ffe5bf",
  panel: "#4f1828",
  metal: "#f2a161",
  secondary: "#ffdac0",
  roughness: 0.38,
  metalness: 0.48,
  light: "#ffe6c8",
  lightIntensity: 2.6,
  font: "manrope",
  display: "fraunces",
  weight: 410,
  panelStyle: "glass",
  network: "orbit",
  motion: { drift: 0.03, rotation: 0.025 },
  createHero(kind, t) {
    const satin = material(t);
    const pale = material(t, t.secondary);
    const one = () =>
      extrude(
        new T.Shape()
          .moveTo(-1.1, 1.8)
          .lineTo(0.2, 3)
          .lineTo(1.1, 3)
          .lineTo(1.1, -2.7)
          .lineTo(2, -2.7)
          .lineTo(2, -3.2)
          .lineTo(-1, -3.2)
          .lineTo(-1, -2.7)
          .lineTo(0.1, -2.7)
          .lineTo(0.1, 1.5)
          .lineTo(-1.1, 0.8)
          .closePath(),
        0.65,
        0.12
      );
    if (kind === "problem")
      return group(
        mesh(one(), satin, [-0.8, 0, 0], [0, -0.25, -0.15]),
        mesh(ring(1.4, 2.2, 0.6, 0.5), pale, [2, 1, -0.7], [0.2, 0.3, 0.45])
      );
    if (kind === "metrics") return group(mesh(ring(2.1, 2.8, 0.58, 0.7), satin, [0, 0, 0], [0.15, -0.35, -0.12]));
    return group(
      mesh(ring(2.1, 2.8, 0.58, 0.7), satin, [-0.3, -0.7, 0], [0.15, -0.35, -0.12]),
      mesh(one(), pale, [1.5, 1.1, -1.2], [0.1, -0.35, 0.1])
    );
  }
} satisfies Template;
