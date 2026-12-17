import type { ManifestNode, ManifestStep } from "@live-presenter/contracts";
import type { CompositionName, HeroKind } from "./types";

export interface Slot {
  x: number;
  y: number;
  width: number;
}
export interface Composition {
  heading: Slot;
  body: Slot;
  second: Slot;
  chart: Slot;
  hero: [number, number, number];
  titleSize: number;
}
const slot = (x: number, y: number, width: number): Slot => ({ x, y, width });
/** Decides the hero object and the layout variant. */
export function nodeKind({ steps }: ManifestNode): HeroKind {
  if (steps.some((s) => s.component_type === "micro_3d_chart")) return "architecture";
  if (steps.some((s) => s.component_type === "image")) return "problem";
  return steps.filter((s) => s.component_type === "metric_card").length > 1 ? "metrics" : "intro";
}
/** The compositions are drawn for a heading plus one or two steps. Other topics use the plain stacked layout. */
export const supportsSlots = (steps: readonly ManifestStep[]): boolean =>
  steps.length <= 3 && steps.every((s, i) => (s.component_type === "heading") === (i === 0));
export const slotFor = (layout: Composition, step: ManifestStep, index: number): Slot =>
  step.component_type === "heading"
    ? layout.heading
    : step.component_type === "micro_3d_chart"
      ? layout.chart
      : index > 1
        ? layout.second
        : layout.body;
const compositions: Record<CompositionName, Composition> = {
  panoramic: {
    heading: slot(95, 70, 1710),
    body: slot(100, 560, 820),
    second: slot(100, 780, 820),
    chart: slot(1030, 350, 790),
    hero: [1500, 620, 1.55],
    titleSize: 186
  },
  "left-bleed": {
    heading: slot(880, 110, 940),
    body: slot(900, 590, 900),
    second: slot(900, 790, 900),
    chart: slot(70, 350, 790),
    hero: [230, 590, 1.7],
    titleSize: 145
  },
  quiet: {
    heading: slot(210, 260, 1000),
    body: slot(215, 650, 910),
    second: slot(1090, 720, 720),
    chart: slot(1030, 350, 790),
    hero: [1640, 320, 1.4],
    titleSize: 106
  },
  split: {
    heading: slot(95, 100, 820),
    body: slot(100, 590, 790),
    second: slot(1040, 770, 770),
    chart: slot(1030, 350, 790),
    hero: [1470, 470, 1.5],
    titleSize: 155
  },
  center: {
    heading: slot(90, 90, 760),
    body: slot(90, 790, 1740),
    second: slot(1010, 730, 810),
    chart: slot(1030, 350, 790),
    hero: [1270, 420, 1.25],
    titleSize: 138
  },
  columns: {
    heading: slot(75, 110, 550),
    body: slot(1310, 470, 530),
    second: slot(1300, 580, 540),
    chart: slot(1030, 350, 790),
    hero: [965, 470, 1.2],
    titleSize: 133
  },
  collage: {
    heading: slot(135, 100, 1100),
    body: slot(150, 640, 850),
    second: slot(1060, 700, 740),
    chart: slot(1030, 350, 790),
    hero: [1550, 540, 1.55],
    titleSize: 148
  }
};
export function compose(name: CompositionName, kind: HeroKind): Composition {
  const base = compositions[name];
  if (kind === "architecture") {
    const left = name === "left-bleed";
    const columns = name === "columns";
    const split = name === "split";
    if (name === "quiet")
      return { ...base, heading: slot(210, 130, 900), body: slot(215, 560, 740), chart: slot(1030, 440, 790), titleSize: 87 };
    if (name === "center")
      return { ...base, heading: slot(90, 80, 810), body: slot(90, 650, 780), chart: slot(1030, 300, 790), titleSize: 94 };
    if (name === "collage")
      return { ...base, heading: slot(135, 90, 980), body: slot(150, 525, 770), chart: slot(1030, 430, 790), titleSize: 102 };
    return {
      ...base,
      heading: slot(left ? 900 : 90, 65, left ? 920 : columns || split ? 760 : 1730),
      titleSize: columns || left || split ? 87 : 110,
      body: slot(left ? 900 : 100, columns ? 510 : 420, left ? 880 : 770),
      hero: [left ? 420 : 1420, 620, 1.1]
    };
  }
  if (kind === "metrics") {
    if (name === "columns")
      return { ...base, heading: slot(75, 85, 580), body: slot(730, 580, 510), hero: [1170, 250, 0.87], titleSize: 112 };
    if (name === "center") return { ...base, heading: slot(90, 70, 900), body: slot(90, 710, 830), hero: [1420, 330, 1], titleSize: 122 };
    if (name === "split" || name === "collage" || name === "quiet")
      return {
        ...base,
        heading: slot(base.heading.x, 85, name === "split" ? 820 : 1040),
        body: slot(base.heading.x + 5, 500, 820),
        second: slot(base.second.x, 700, base.second.width),
        hero: [1620, 350, 0.83],
        titleSize: 123
      };
    return {
      ...base,
      heading: slot(base.heading.x, 70, base.heading.width),
      body: slot(base.body.x, 430, base.body.width),
      second: slot(base.body.x, 760, base.body.width),
      hero: [base.hero[0], 610, 1.12],
      titleSize: 130
    };
  }
  return base;
}
