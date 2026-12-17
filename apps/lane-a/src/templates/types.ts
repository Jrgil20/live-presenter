import type { Group } from "three";

export type CompositionName = "panoramic" | "left-bleed" | "quiet" | "split" | "center" | "columns" | "collage";
export type HeroKind = "intro" | "problem" | "architecture" | "metrics";
export type FontName = "manrope" | "archivo" | "fraunces" | "fraunces-italic";
export interface Template {
  order: number;
  id: string;
  name: string;
  composition: CompositionName;
  bg: string;
  background: string;
  ink: string;
  muted: string;
  accent: string;
  panel: string;
  metal: string;
  secondary: string;
  roughness: number;
  metalness: number;
  light: string;
  lightIntensity: number;
  font: FontName;
  display: FontName;
  weight: number;
  panelStyle: "glass" | "rule" | "paper" | "stitched" | "block";
  network: "orbit" | "line" | "steps" | "thread";
  motion: { drift: number; rotation: number };
  heroScale?: number;
  createHero: (kind: HeroKind, template: Template) => Group;
}
