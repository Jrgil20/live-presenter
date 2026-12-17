import * as T from "three";
import { group, material, mesh } from "./geometry";
import type { Template } from "./types";

export default {
  order: 13,
  id: "picnic",
  name: "Picnic",
  composition: "center",
  bg: "#eaf0cc",
  background: "linear-gradient(0deg,#d9e8a8 0%,#d9e8a8 27%,transparent 27%),linear-gradient(150deg,#f2f0d6 35%,#b8dce0 100%)",
  ink: "#203822",
  muted: "#354c29",
  accent: "#334d24",
  panel: "#f5f2d7",
  metal: "#e6b33f",
  secondary: "#799644",
  roughness: 0.46,
  metalness: 0.03,
  light: "#fff9e7",
  lightIntensity: 2,
  font: "archivo",
  display: "fraunces",
  weight: 780,
  panelStyle: "paper",
  network: "thread",
  motion: { drift: 0.035, rotation: 0.035 },
  createHero(kind, t) {
    const yellow = material(t),
      green = material(t, t.secondary),
      white = material(t, "#faf1d5"),
      red = material(t, "#d5694f");
    const g = group();
    if (kind === "metrics")
      return group(
        mesh(new T.SphereGeometry(1.8, 40, 24), red, [-0.6, -0.3, 0], [0, 0, 0], [1, 1.15, 1]),
        mesh(new T.SphereGeometry(1.3, 32, 24), yellow, [1.7, -0.7, 0.5]),
        mesh(new T.SphereGeometry(0.6, 24, 16), green, [0, 1.8, 0], [0, 0, -0.5], [1.6, 0.4, 1])
      );
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      g.add(mesh(new T.SphereGeometry(0.9, 28, 20), white, [Math.cos(a) * 1.45, Math.sin(a) * 1.45 + 0.5, 0], [0, 0, a], [1.2, 0.8, 0.7]));
    }
    g.add(
      mesh(new T.SphereGeometry(0.9, 32, 24), yellow, [0, 0.5, 0.7]),
      mesh(new T.CylinderGeometry(0.13, 0.16, 3.7, 16), green, [0, -2, 0], [0, 0, 0.12]),
      mesh(new T.SphereGeometry(0.75, 24, 16), green, [0.8, -2, 0], [0, 0, 0.4], [1.4, 0.45, 0.6])
    );
    if (kind === "problem") {
      g.children[1]!.position.add(new T.Vector3(1.8, 1, 0.5));
      g.children[7]!.scale.y = 0.5;
      g.children[7]!.position.y = -1;
      g.children[8]!.position.y = -1;
    }
    return g;
  }
} satisfies Template;
