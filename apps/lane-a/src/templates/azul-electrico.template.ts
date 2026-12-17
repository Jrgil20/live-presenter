import * as T from "three";
import { extrude, group, material, mesh } from "./geometry";
import type { Template } from "./types";

export default {
  order: 7,
  id: "azul-electrico",
  name: "Azul eléctrico",
  composition: "split",
  bg: "#1738bd",
  background: "linear-gradient(90deg,#1738bd 0%,#1738bd 49%,#d8d7c8 49%,#f0eddf)",
  ink: "#fff9e9",
  muted: "#e4eaff",
  accent: "#fff3d2",
  panel: "#132c8b",
  metal: "#315be1",
  secondary: "#f0e7cf",
  roughness: 0.23,
  metalness: 0.38,
  light: "#ffffff",
  lightIntensity: 2.2,
  font: "manrope",
  display: "fraunces-italic",
  weight: 440,
  panelStyle: "block",
  network: "line",
  motion: { drift: 0.02, rotation: 0.035 },
  createHero(kind, t) {
    const blue = material(t);
    const ivory = material(t, t.secondary);
    if (kind === "problem")
      return group(
        ...[0, 1, 2, 3].map((i) =>
          mesh(
            new T.ConeGeometry(1, 2.4, 4),
            i === 3 ? ivory : blue,
            [(i - 1.5) * 1.25, i === 3 ? 1.7 : 0, 0],
            [0.2, 0.7, i === 3 ? -0.5 : 0]
          )
        )
      );
    if (kind === "metrics")
      return group(
        mesh(new T.OctahedronGeometry(2.6), blue, [0, 0, 0], [0.2, 0.4, 0.1]),
        mesh(new T.SphereGeometry(0.8, 32, 24), ivory, [2.1, -1.8, 0.6])
      );
    const frame = new T.Shape().moveTo(-2, -2).lineTo(2, -2).lineTo(2, 2).lineTo(-2, 2).closePath();
    frame.holes.push(new T.Path().moveTo(-1.1, -1.1).lineTo(-1.1, 1.1).lineTo(1.1, 1.1).lineTo(1.1, -1.1).closePath());
    return group(
      mesh(extrude(frame, 1, 0.05), blue, [0, 0, 0], [0.2, 0.4, -0.2]),
      mesh(new T.ConeGeometry(1.4, 3.6, 3), ivory, [1.1, 2.5, -0.6], [0.1, -0.4, 0.5]),
      mesh(new T.SphereGeometry(0.9, 40, 24), ivory, [-2.2, -2.3, 2.2])
    );
  }
} satisfies Template;
