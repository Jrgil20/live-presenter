import * as T from "three";
import { group, material, mesh } from "./geometry";
import type { Template } from "./types";

export default {
  order: 8,
  id: "rosa-pixel",
  name: "Rosa píxel",
  composition: "columns",
  bg: "#f390c4",
  background:
    "linear-gradient(90deg,transparent 33.5%,#e681b6 33.5%,#e681b6 34%,transparent 34%,transparent 66.5%,#e681b6 66.5%,#e681b6 67%,transparent 67%),#f390c4",
  ink: "#261023",
  muted: "#401934",
  accent: "#36102b",
  panel: "#ffc3e2",
  metal: "#bbff3f",
  secondary: "#3c1239",
  roughness: 0.65,
  metalness: 0.03,
  light: "#fff7fc",
  lightIntensity: 2,
  font: "archivo",
  display: "archivo",
  weight: 850,
  panelStyle: "block",
  network: "steps",
  motion: { drift: 0.025, rotation: 0 },
  createHero(kind, t) {
    const green = material(t);
    const plum = material(t, t.secondary);
    const g = group();
    const pattern: [number, number][] =
      kind === "metrics"
        ? [
            [0, 0],
            [1, 0],
            [2, 0],
            [0, 1],
            [2, 1],
            [0, 2],
            [2, 2],
            [0, 3],
            [1, 3],
            [2, 3]
          ]
        : kind === "problem"
          ? [
              [0, 0],
              [1, 0],
              [1, 1],
              [2, 1],
              [4, 3],
              [4, 4]
            ]
          : [
              [0, 0],
              [1, 0],
              [1, 1],
              [2, 1],
              [2, 2],
              [3, 2],
              [3, 3],
              [2, 3],
              [2, 4],
              [1, 4],
              [1, 5]
            ];
    pattern.forEach(([x, y], i) =>
      g.add(
        mesh(
          new T.BoxGeometry(0.94, 0.94, 0.9),
          i % 4 === 0 ? plum : green,
          [(x - 1.5) * 1.0, (y - 2.5) * 1.0, (i % 3) * 0.12],
          [0, -0.22, 0]
        )
      )
    );
    return g;
  }
} satisfies Template;
