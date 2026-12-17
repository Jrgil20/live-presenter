import type { Template } from "./types";

const modules = import.meta.glob<{ default: Template }>("./*.template.ts", { eager: true });

export const templates: Template[] = Object.values(modules)
  .map((module) => module.default)
  .sort((a, b) => a.order - b.order);

export const defaultTemplate = templates[0]!;

/** Only bundled templates exist. Anything else is null, so an unknown id never reaches the screen. */
export const findTemplate = (id: unknown): Template | null => templates.find((t) => t.id === id) ?? null;

export type { Template } from "./types";
