import * as T from "three";
import { curve, group, material, mesh, star } from "./geometry";
import type { Template } from "./types";

export default {
  order: 5,
  id: "lima",
  name: "Lima",
  composition: "panoramic",
  bg: "#d6f545",
  background: "linear-gradient(165deg,#f3f5dd 0%,#eff5ca 34%,#daff36 34%,#c8ef28 100%)",
  ink: "#142007",
  muted: "#263911",
  accent: "#20320d",
  panel: "#f4f6dc",
  metal: "#9ec910",
  secondary: "#142007",
  roughness: 0.4,
  metalness: 0.04,
  light: "#ffffff",
  lightIntensity: 2.3,
  font: "archivo",
  display: "archivo",
  weight: 900,
  panelStyle: "block",
  network: "line",
  motion: { drift: 0.04, rotation: 0.05 },
  createHero(kind, t) {
    const green = material(t);
    const ink = material(t, t.secondary);
    if (kind === "metrics")
      return group(
        mesh(star(10, 2.7, 1.9, 0.55), ink, [0, 0, 0], [0.2, -0.3, 0.2]),
        mesh(new T.SphereGeometry(0.9, 32, 24), green, [0, 0, 0.85])
      );
    if (kind === "problem")
      return group(
        mesh(
          curve((u) => [(u - 0.5) * 6, Math.sin(u * 5 * Math.PI) * 1.2, Math.cos(u * 5 * Math.PI) * 0.4], 0.3),
          ink,
          [0, -0.5, 0],
          [0, 0, 0.3]
        ),
        mesh(
          curve((u) => [u * 2, u * 2, 0.3], 0.28),
          green,
          [1, 1, 0],
          [0, 0, -0.3]
        )
      );
    return group(
      mesh(
        curve((u) => [Math.sin(u * Math.PI * 5) * 2, (u - 0.5) * 6, Math.cos(u * Math.PI * 5) * 0.65], 0.33),
        ink,
        [0, 0, 0],
        [0.05, -0.2, -0.45]
      ),
      mesh(
        curve((u) => [Math.sin(u * Math.PI * 3) * 1.5, (u - 0.5) * 6, Math.cos(u * Math.PI * 3) * 0.7], 0.36),
        green,
        [0.9, 0.2, -0.8],
        [0, 0, -0.3]
      )
    );
  }
} satisfies Template;
