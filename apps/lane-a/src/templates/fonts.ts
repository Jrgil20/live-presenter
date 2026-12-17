import "@fontsource-variable/archivo/wght.css";
import "@fontsource-variable/fraunces/full-italic.css";
import "@fontsource-variable/fraunces/full.css";
import "@fontsource-variable/manrope/wght.css";
import type { FontName } from "./types";

/** Bundled with the app: the talk must not depend on the network. */
export const FONTS: Record<FontName, { family: string; style: "normal" | "italic" }> = {
  manrope: { family: '"Manrope Variable"', style: "normal" },
  archivo: { family: '"Archivo Variable"', style: "normal" },
  fraunces: { family: '"Fraunces Variable"', style: "normal" },
  "fraunces-italic": { family: '"Fraunces Variable"', style: "italic" }
};
