import * as T from "three";
import { curve, group, material, mesh } from "./geometry";
import type { Template } from "./types";

export default {
  order: 9,
  id: "monocromo",
  name: "Monocromo",
  composition: "columns",
  bg: "#e6e6e1",
  background:
    "linear-gradient(90deg,transparent 34%,#bcbeb5 34%,#bcbeb5 34.1%,transparent 34.1%,transparent 66.5%,#bcbeb5 66.5%,#bcbeb5 66.6%,transparent 66.6%),#e6e6e1",
  ink: "#171917",
  muted: "#383d36",
  accent: "#24291f",
  panel: "#f1f2eb",
  metal: "#929890",
  secondary: "#f0ed38",
  roughness: 0.36,
  metalness: 0.3,
  light: "#ffffff",
  lightIntensity: 2,
  font: "archivo",
  display: "archivo",
  weight: 480,
  panelStyle: "rule",
  network: "line",
  motion: { drift: 0.01, rotation: 0.035 },
  createHero(kind, t) {
    const grey = material(t);
    const yellow = material(t, t.secondary);
    if (kind === "metrics")
      return group(
        mesh(
          curve((u) => [Math.cos(u * Math.PI * 8) * 1.9, (u - 0.5) * 5, Math.sin(u * Math.PI * 8) * 1.3], 0.24),
          grey
        ),
        mesh(new T.SphereGeometry(0.6, 24, 16), yellow, [0, 3, 0])
      );
    const g = group();
    for (let i = 0; i < 17; i++)
      g.add(
        mesh(
          new T.TorusGeometry(1.5 + Math.sin(i * 0.22) * 0.6, 0.13, 10, 64),
          i === 16 ? yellow : grey,
          [kind === "problem" && i > 12 ? 1.2 : 0, (i - 8) * 0.3, 0],
          [Math.PI / 2, 0, kind === "problem" && i > 12 ? 0.35 : 0]
        )
      );
    return g;
  }
} satisfies Template;
