import * as T from "three";
import { curve, extrude, fold, grain, group, material, mesh } from "./geometry";
import type { Template } from "./types";

export default {
  order: 15,
  id: "papel",
  name: "Papel",
  composition: "collage",
  bg: "#dfdacd",
  background: "radial-gradient(ellipse at 20% 12%,#f9f4e8,transparent 75%),#dfdacd",
  ink: "#282b2a",
  muted: "#484d49",
  accent: "#3c4e57",
  panel: "#f4efe3",
  metal: "#f4ecd9",
  secondary: "#96b0b8",
  roughness: 0.92,
  metalness: 0.01,
  light: "#fff8e7",
  lightIntensity: 1.8,
  font: "manrope",
  display: "fraunces",
  weight: 420,
  panelStyle: "paper",
  network: "thread",
  motion: { drift: 0.025, rotation: 0.02 },
  createHero(kind, t) {
    const paper = material(t, "#ffffff");
    paper.map = grain("paper", t.metal);
    const blue = material(t, t.secondary);
    const clip = material({ ...t, metalness: 0.85, roughness: 0.2 }, "#6b7374");
    const torn = new T.Shape().moveTo(-2, -2.7).lineTo(2, -2.7).lineTo(2, 2.7);
    for (let i = 0; i <= 18; i++) torn.lineTo(2 - (i * 4) / 18, 2.55 + Math.sin(i * 2.7) * 0.13);
    torn.lineTo(-2, -2.7);
    const g = group(
      mesh(extrude(torn, 0.035, 0.01), blue, [-0.2, -0.4, -0.8], [0, -0.25, -0.25]),
      mesh(fold(4, 5.8, 0.9, 1.5), paper, [0.4, 0, 0], [0.1, -0.3, 0.13])
    );
    if (kind === "metrics") g.add(mesh(extrude(torn, 0.04, 0.01), paper, [-1.3, 1.3, 0.5], [0, 0.2, -0.45], [0.65, 0.65, 0.65]));
    if (kind === "problem") g.children[1]!.rotation.z = -0.45;
    g.add(
      mesh(
        curve((u) => {
          const a = u * Math.PI * 3.7;
          const x = Math.cos(a);
          return [x * (0.34 - u * 0.1), Math.sin(a) * 0.22 + Math.tanh(Math.sin(a) * 8) * 0.62 + 1.9, 0.35 + u * 0.05];
        }, 0.045),
        clip,
        [0.9, 0, 0.7]
      )
    );
    return g;
  }
} satisfies Template;
