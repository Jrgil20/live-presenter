import type { ManifestNode } from "@live-presenter/contracts";
import { readChart, type ChartData } from "../inventory/content";

/** Shared by the HTML labels and the WebGL bars, in px inside the chart slot. */
export const CHART = { width: 720, baseline: 430, maxHeight: 350, barWidth: 135 };
const MAX_COLUMNS = 4;

export interface Column {
  label: string;
  value: number;
  /** Centre of the column. */
  x: number;
  height: number;
}

/** Null when columns would mislead or not fit: negative values or more than four series. */
export function chartColumns(chart: ChartData | null): Column[] | null {
  if (!chart || chart.series.length > MAX_COLUMNS || chart.series.some((s) => s.value < 0)) return null;
  const max = Math.max(...chart.series.map((s) => s.value)) || 1;
  const step = CHART.width / chart.series.length;
  return chart.series.map((s, i) => ({ ...s, x: step * (i + 0.5), height: (s.value / max) * CHART.maxHeight }));
}

/** The chart step of a topic, if it can be drawn as columns. */
export function columnStep(node: ManifestNode): { index: number; columns: Column[] } | null {
  const index = node.steps.findIndex((s) => s.component_type === "micro_3d_chart");
  const columns = chartColumns(readChart(node.steps[index]?.payload));
  return columns && { index, columns };
}
