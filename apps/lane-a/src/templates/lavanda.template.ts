import * as T from "three";
import { group, material, mesh } from "./geometry";
import type { Template } from "./types";

export default {
  order: 10,
  id: "lavanda",
  name: "Lavanda",
  composition: "center",
  bg: "#e4d6ed",
  background: "radial-gradient(ellipse at 74% 8%,#b5a0d4,transparent 58%),linear-gradient(150deg,#ece0f4,#f3d5bb)",
  ink: "#30213e",
  muted: "#4a3656",
  accent: "#4a315c",
  panel: "#f2e4ef",
  metal: "#b39bcf",
  secondary: "#edb496",
  roughness: 0.38,
  metalness: 0.02,
  light: "#fff0e8",
  lightIntensity: 2,
  font: "manrope",
  display: "fraunces",
  weight: 650,
  panelStyle: "paper",
  network: "orbit",
  motion: { drift: 0.045, rotation: 0.04 },
  createHero(kind, t) {
    const vinyl = material(t);
    const peach = material(t, t.secondary);
    if (kind === "problem")
      return group(
        ...[0, 1, 2].map((i) =>
          mesh(
            new T.CapsuleGeometry(0.72, 2, 8, 32),
            i === 2 ? peach : vinyl,
            [(i - 1) * 1.7, i === 2 ? 1.4 : 0, 0],
            [0, 0, i === 2 ? -0.7 : 0.2]
          )
        )
      );
    if (kind === "metrics")
      return group(
        mesh(new T.TorusGeometry(1.7, 0.7, 24, 64), vinyl, [0, 0, 0], [0.3, -0.2, 0.2]),
        mesh(new T.SphereGeometry(0.95, 32, 24), peach, [1.9, -1.2, 0.6])
      );
    return group(
      ...[0, 1, 2, 3, 4].map((i) => {
        const a = (i * Math.PI * 2) / 5;
        return mesh(
          new T.CapsuleGeometry(0.83, 1.6, 8, 32),
          i % 2 ? peach : vinyl,
          [Math.cos(a) * 1.7, Math.sin(a) * 1.7, Math.sin(a) * 0.4],
          [0, 0.2, a - Math.PI / 2]
        );
      }),
      mesh(new T.SphereGeometry(1.1, 40, 24), peach, [0, 0, 1])
    );
  }
} satisfies Template;
