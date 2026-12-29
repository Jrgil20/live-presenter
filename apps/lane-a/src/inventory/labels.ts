import type { ComponentType, ManifestStep } from "@live-presenter/contracts";

const STEP_TYPES: Record<ComponentType, string> = {
  heading: "Título",
  metric_card: "Dato",
  code_block: "Bloque de código",
  micro_3d_chart: "Gráfico",
  image: "Imagen"
};

/** What a step is, in words the speaker knows. Internal ids stay out of the interface. */
export const stepTypeLabel = (step: ManifestStep): string => STEP_TYPES[step.component_type];
