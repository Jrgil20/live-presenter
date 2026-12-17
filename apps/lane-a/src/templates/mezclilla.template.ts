import * as T from "three";
import { curve, extrude, grain, group, material, mesh, star } from "./geometry";
import type { Template } from "./types";

export default {
  order: 14,
  id: "mezclilla",
  name: "Mezclilla",
  composition: "quiet",
  bg: "#1b385b",
  background:
    "repeating-linear-gradient(127deg,#ffffff06 0px,#ffffff06 1px,transparent 1px,transparent 5px),linear-gradient(130deg,#18344f,#315e86)",
  ink: "#fff3dc",
  muted: "#ebdfc9",
  accent: "#ffe1a1",
  panel: "#213e5b",
  metal: "#99b9d0",
  secondary: "#d3b889",
  roughness: 0.94,
  metalness: 0.02,
  light: "#fff0db",
  lightIntensity: 1.9,
  font: "archivo",
  display: "archivo",
  weight: 800,
  panelStyle: "stitched",
  network: "thread",
  motion: { drift: 0.03, rotation: 0.025 },
  heroScale: 1.2,
  createHero(kind, t) {
    const fabric = material(t, "#ffffff");
    fabric.map = grain("denim", t.metal);
    const tan = material(t, t.secondary);
    const heart = () =>
      extrude(
        new T.Shape().moveTo(0, -2).bezierCurveTo(-4, 0.4, -1.8, 3, 0, 1.3).bezierCurveTo(1.8, 3, 4, 0.4, 0, -2).closePath(),
        0.4,
        0.2
      );
    const g =
      kind === "metrics"
        ? group(mesh(heart(), fabric, [0, 0, 0], [0.1, -0.3, 0.2]))
        : group(
            mesh(star(5, 2.6, 1.25, 0.7), fabric, [0, 0, 0], [0.15, -0.3, 0.15]),
            mesh(heart(), tan, [-2, -1.6, -0.7], [0, 0.2, -0.3], [0.55, 0.55, 0.55])
          );
    if (kind === "problem") g.children[1]!.position.set(-1.35, -2.5, 0.9);
    g.add(
      mesh(
        curve((u) => [Math.cos(u * Math.PI * 2) * 2.9, Math.sin(u * Math.PI * 2) * 2.8, -0.8], 0.025),
        tan
      )
    );
    return g;
  }
} satisfies Template;
