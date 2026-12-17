import * as T from "three";
import { grain, group, material, mesh, ring } from "./geometry";
import type { Template } from "./types";

export default {
  order: 4,
  id: "editorial-negro",
  name: "Editorial negro",
  composition: "left-bleed",
  bg: "#191b16",
  background: "linear-gradient(90deg,#52543f 0%,#34372b 38%,#191b16 46%)",
  ink: "#f2ead9",
  muted: "#ddd8c8",
  accent: "#e6d7b6",
  panel: "#26291f",
  metal: "#b1aa8e",
  secondary: "#4b503d",
  roughness: 0.93,
  metalness: 0.02,
  light: "#ffeac7",
  lightIntensity: 2.2,
  font: "manrope",
  display: "fraunces",
  weight: 350,
  panelStyle: "rule",
  network: "line",
  motion: { drift: 0, rotation: 0.01 },
  createHero(kind, t) {
    const stone = material(t, "#ffffff");
    stone.map = grain("stone", t.metal);
    const dark = material(t, t.secondary);
    if (kind === "problem")
      return group(
        ...[0, 1, 2].map((i) =>
          mesh(
            new T.DodecahedronGeometry(1.2, 1),
            i === 2 ? dark : stone,
            [i === 2 ? 2 : -0.4, i * 1.8 - 1.8, 0],
            [0.1, i, 0.3],
            [1.4, 0.6, 0.8]
          )
        )
      );
    if (kind === "metrics")
      return group(
        mesh(new T.IcosahedronGeometry(2.4, 1), stone, [0, -0.5, 0], [0.3, 0.4, 0.3], [1.2, 0.7, 0.7]),
        mesh(new T.CylinderGeometry(0.9, 1.1, 3, 32), dark, [0.2, 1.8, -0.3], [0, 0, -0.2])
      );
    return group(
      mesh(ring(2.4, 3.1, 0.57, 0.8), stone, [0, 0.2, 0], [0, -0.3, -0.15]),
      mesh(new T.BoxGeometry(5.2, 0.65, 2.5), dark, [0, -3.3, 0.1], [0, -0.25, 0])
    );
  }
} satisfies Template;
