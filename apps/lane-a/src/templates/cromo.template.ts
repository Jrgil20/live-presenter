import * as T from "three";
import { group, material, mesh, ring } from "./geometry";
import type { Template } from "./types";

export default {
  order: 2,
  id: "cromo",
  name: "Cromo",
  composition: "left-bleed",
  bg: "#b8c8df",
  background: "radial-gradient(ellipse at 8% 47%,#f4f9ff,transparent 53%),linear-gradient(130deg,#b1c9e8,#d9e0e9 65%,#c3cddd)",
  ink: "#0b162c",
  muted: "#263950",
  accent: "#172f57",
  panel: "#e3eaf2",
  metal: "#b9d2eb",
  secondary: "#132944",
  roughness: 0.12,
  metalness: 1,
  light: "#edf7ff",
  lightIntensity: 2,
  font: "manrope",
  display: "fraunces-italic",
  weight: 380,
  panelStyle: "rule",
  network: "orbit",
  motion: { drift: 0.025, rotation: 0.055 },
  createHero(kind, t) {
    const silver = material(t);
    const black = material(t, t.secondary);
    if (kind === "problem")
      return group(
        ...[0, 1, 2].map((i) =>
          mesh(ring(2, 0.65, 0.67, 0.4), silver, [i === 2 ? 1.6 : 0, (i - 1) * 1.9, i * 0.3], [0.5, 0.3, i === 2 ? -0.6 : 0.15])
        )
      );
    if (kind === "metrics")
      return group(
        mesh(new T.TorusKnotGeometry(1.65, 0.48, 160, 20, 2, 3), silver, [0, 0, 0], [0.2, 0.2, -0.3]),
        mesh(new T.SphereGeometry(0.85, 40, 24), black, [1.7, -1.8, 0.3])
      );
    // Polished stones balanced off centre, from the widest to the smallest.
    const stones = [
      [0, -2.5, 2.9, 0.95],
      [0.45, -0.95, 2.15, 0.78],
      [-0.2, 0.4, 1.6, 0.68],
      [0.3, 1.6, 1.1, 0.6]
    ] as const;
    return group(
      ...stones.map(([x, y, r, h], i) =>
        mesh(new T.SphereGeometry(1, 64, 40), silver, [x, y, i * 0.12], [0.12, 0, i % 2 ? -0.1 : 0.07], [r, h, r * 0.8])
      ),
      mesh(new T.SphereGeometry(0.5, 40, 28), black, [0.05, 2.65, 0.45])
    );
  }
} satisfies Template;
