/** Lightweight id list so HUD validation does not pull three.js into the HUD bundle. */
export const TEMPLATE_IDS = [
  "atardecer",
  "azul-electrico",
  "cromo",
  "editorial-negro",
  "lavanda",
  "lima",
  "mezclilla",
  "monocromo",
  "noche",
  "oliva",
  "papel",
  "picnic",
  "retro",
  "rojo-difuso",
  "rosa-pixel"
] as const;

export type TemplateId = (typeof TEMPLATE_IDS)[number];

const KNOWN: ReadonlySet<string> = new Set(TEMPLATE_IDS);

export const isTemplateId = (id: string): id is TemplateId => KNOWN.has(id);
