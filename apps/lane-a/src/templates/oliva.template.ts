import * as T from "three";
import { fold, group, material, mesh } from "./geometry";
import type { Template } from "./types";

export default {
  order: 11,
  id: "oliva",
  name: "Oliva",
  composition: "columns",
  bg: "#3e4932",
  background: "linear-gradient(90deg,#3e4932 34%,#505c3f 34%,#505c3f 66.6%,#3e4932 66.6%)",
  ink: "#f5f1dc",
  muted: "#e2e6cd",
  accent: "#edf0d1",
  panel: "#35412b",
  metal: "#b9b996",
  secondary: "#717e50",
  roughness: 0.6,
  metalness: 0.18,
  light: "#fff2ce",
  lightIntensity: 2,
  font: "manrope",
  display: "manrope",
  weight: 250,
  panelStyle: "rule",
  network: "thread",
  motion: { drift: 0.025, rotation: 0.015 },
  createHero(kind, t) {
    const silk = material(t);
    silk.sheen = 1;
    silk.sheenColor.set("#e5e1b8");
    silk.sheenRoughness = 0.5;
    const green = material(t, t.secondary);
    if (kind === "metrics")
      return group(
        mesh(fold(4.5, 4, 0.8, 5), silk, [0, 0, 0], [0.2, 0.3, -0.3]),
        mesh(new T.CylinderGeometry(0.05, 0.05, 5.3, 12), green, [0, 2.2, 0], [0, 0, Math.PI / 2])
      );
    return group(
      mesh(fold(4.3, 6, 0.6, kind === "problem" ? 3 : 6), silk, [0, 0, 0], [0.1, -0.3, -0.12]),
      mesh(fold(3.7, 5.3, 0.5, 5), green, [kind === "problem" ? 1.8 : 0.6, -0.45, -0.8], [0.1, -0.2, kind === "problem" ? 0.35 : -0.14])
    );
  }
} satisfies Template;
