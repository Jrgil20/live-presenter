import type { LatencySummary } from "./replay-harness.js";
import type { ReplayReport } from "./replay-harness.js";

export interface ReplayEvidenceReportEntry {
  readonly take?: string;
  readonly report: ReplayReport;
}

export type ReplayEvidenceInput = ReplayReport | ReplayEvidenceReportEntry;

interface EvidenceGroup {
  readonly label: string;
  readonly reports: ReplayReport[];
  readonly takes: string[];
}

interface CombinedMetrics {
  readonly reportCount: number;
  readonly audioDurationMs: number;
  readonly chunksSent: number;
  readonly partialFrames: number;
  readonly finalFrames: number;
  readonly uniqueSegments: number;
  readonly retractedSegments: number;
  readonly latePartialsAfterFinal: number;
  readonly degradedEvents: number;
  readonly lexicalEvaluations: number;
  readonly lexicalPreloads: number;
  readonly lexicalUndos: number;
  readonly lexicalHolds: number;
  readonly qaPreloads: number;
  readonly qaOffInventory: number;
  readonly lexicalLatency: LatencySummary;
  readonly semanticEvaluations: number;
  readonly semanticPreloads: number;
  readonly semanticHolds: number;
  readonly semanticUnknowns: number;
  readonly semanticLatency: LatencySummary;
  readonly asrDeliveryLatency: LatencySummary;
  readonly partialLatency: LatencySummary;
  readonly finalLatency: LatencySummary;
  readonly totalFrames: number;
}

const PENDING = "Pending";

function escapeMarkdownCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

function summarizeLatency(samples: readonly number[]): LatencySummary {
  if (samples.length === 0) {
    return { count: 0, p50Ms: null, p95Ms: null, maxMs: null };
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const percentile = (p: number): number => {
    const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
    return Number((sorted[index] ?? 0).toFixed(3));
  };
  return {
    count: sorted.length,
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
    maxMs: Number((sorted[sorted.length - 1] ?? 0).toFixed(3))
  };
}

function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(3)));
}

function formatLatencyP50P95(summary: LatencySummary): string {
  if (summary.count === 0 || summary.p50Ms === null || summary.p95Ms === null) {
    return PENDING;
  }
  return `p50 ${formatNumber(summary.p50Ms)} ms / p95 ${formatNumber(summary.p95Ms)} ms (n=${summary.count})`;
}

function combineReports(reports: readonly ReplayReport[]): CombinedMetrics {
  const frames = reports.flatMap((report) => [...report.frames]);
  const semanticDecisions = reports.flatMap((report) => [...report.semanticDecisions]);
  const sum = (pick: (report: ReplayReport) => number): number =>
    reports.reduce((total, report) => total + pick(report), 0);

  return {
    reportCount: reports.length,
    audioDurationMs: sum((report) => report.audioDurationMs),
    chunksSent: sum((report) => report.chunksSent),
    partialFrames: sum((report) => report.asrMetrics.partialFrames),
    finalFrames: sum((report) => report.asrMetrics.finalFrames),
    uniqueSegments: sum((report) => report.asrMetrics.uniqueSegments),
    retractedSegments: sum((report) => report.asrMetrics.retractedSegments),
    latePartialsAfterFinal: sum((report) => report.asrMetrics.latePartialsAfterFinal),
    degradedEvents: sum((report) => report.asrMetrics.degradedEvents),
    lexicalEvaluations: sum((report) => report.lexicalMetrics.evaluations),
    lexicalPreloads: sum((report) => report.lexicalMetrics.preloads),
    lexicalUndos: sum((report) => report.lexicalMetrics.undos),
    lexicalHolds: sum((report) => report.lexicalMetrics.holds),
    qaPreloads: sum((report) => report.lexicalMetrics.qaPreloads),
    qaOffInventory: sum((report) => report.lexicalMetrics.qaOffInventory),
    lexicalLatency: summarizeLatency(frames.map((record) => record.lexicalDurationMs)),
    semanticEvaluations: sum((report) => report.semanticMetrics.evaluations),
    semanticPreloads: sum((report) => report.semanticMetrics.preloads),
    semanticHolds: sum((report) => report.semanticMetrics.holds),
    semanticUnknowns: sum((report) => report.semanticMetrics.unknowns),
    semanticLatency: summarizeLatency(semanticDecisions.map((decision) => decision.durationMs)),
    asrDeliveryLatency: summarizeLatency(frames.map((record) => record.sinceLastChunkSentMs)),
    partialLatency: summarizeLatency(
      frames.filter((record) => !record.frame.is_final).map((record) => record.sinceLastChunkSentMs)
    ),
    finalLatency: summarizeLatency(
      frames.filter((record) => record.frame.is_final).map((record) => record.sinceLastChunkSentMs)
    ),
    totalFrames: frames.length
  };
}

function isReportEntry(value: ReplayEvidenceInput): value is ReplayEvidenceReportEntry {
  return (
    typeof value === "object" &&
    value !== null &&
    "report" in value &&
    !("providerLabel" in value)
  );
}

function normalizeEntries(
  input: readonly ReplayEvidenceInput[] | ReplayEvidenceInput
): ReplayEvidenceReportEntry[] {
  const rawEntries: readonly ReplayEvidenceInput[] = Array.isArray(input)
    ? input
    : [input as ReplayEvidenceInput];
  const entries: ReplayEvidenceReportEntry[] = [];
  for (const item of rawEntries) {
    if (isReportEntry(item)) {
      entries.push(item.take === undefined ? { report: item.report } : { take: item.take, report: item.report });
    } else {
      entries.push({ report: item });
    }
  }
  return entries;
}

function groupEntries(entries: readonly ReplayEvidenceReportEntry[]): EvidenceGroup[] {
  const groups = new Map<string, EvidenceGroup>();
  for (const entry of entries) {
    const providerLabel = entry.report.providerLabel.trim().length > 0 ? entry.report.providerLabel : "unknown";
    const roleSuffix = entry.report.role === "mic_presenter" ? "" : ` (${entry.report.role})`;
    const label = `${providerLabel}${roleSuffix}`;
    const existing = groups.get(label);
    if (existing === undefined) {
      groups.set(label, {
        label,
        reports: [entry.report],
        takes: entry.take === undefined ? [] : [entry.take]
      });
    } else {
      existing.reports.push(entry.report);
      if (entry.take !== undefined) {
        existing.takes.push(entry.take);
      }
    }
  }
  return [...groups.values()];
}

function stabilityCell(metrics: CombinedMetrics): string {
  if (metrics.totalFrames === 0 && metrics.uniqueSegments === 0) {
    return PENDING;
  }
  const retractionRate =
    metrics.uniqueSegments === 0
      ? 0
      : (metrics.retractedSegments / metrics.uniqueSegments) * 100;
  return `${metrics.retractedSegments}/${metrics.uniqueSegments} segments retracted (${formatNumber(retractionRate)}%), late partials: ${metrics.latePartialsAfterFinal}, partials: ${metrics.partialFrames}, finals: ${metrics.finalFrames}`;
}

function markdownTable(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  const headerLine = `| ${headers.map(escapeMarkdownCell).join(" | ")} |`;
  const separatorLine = `| ${headers.map(() => "---").join(" | ")} |`;
  const bodyLines = rows.map(
    (row) => `| ${row.map((cell) => escapeMarkdownCell(cell)).join(" | ")} |`
  );
  return [headerLine, separatorLine, ...bodyLines].join("\n");
}

/**
 * Formats `runWavReplay` JSON reports as a Markdown evidence table matching the
 * mandatory rows in `docs/11-audio-provider-evaluation.md` (D-07). Metrics that
 * a replay report cannot measure (WER, precision/recall, cost) remain `Pending`.
 */
export function formatReplayEvidenceMarkdown(
  reports: readonly ReplayEvidenceInput[] | ReplayEvidenceInput
): string {
  const entries = normalizeEntries(reports);
  const groups = groupEntries(entries);
  const groupMetrics = groups.map((group) => ({
    group,
    metrics: combineReports(group.reports)
  }));

  if (groupMetrics.length === 0) {
    return "No replay reports provided; all evidence metrics are Pending.";
  }

  const headers = ["Mandatory metric", "Operational definition", ...groups.map((group) => group.label)];
  const mandatoryRows: string[][] = [
    [
      "Trigger precision / recall",
      "Positive manifest trigger phrases (Take 1)",
      ...groupMetrics.map(() => PENDING)
    ],
    [
      "False positives on traps",
      "Negations, rhetorical/partial traps (Take 3)",
      ...groupMetrics.map(() => PENDING)
    ],
    [
      "Glossary WER",
      "Error on `glossary_bias` terms and polysemy (Take 2)",
      ...groupMetrics.map(() => PENDING)
    ],
    [
      "Code-switching WER",
      "Error on Spanish/English mixed segments (Take 2)",
      ...groupMetrics.map(() => PENDING)
    ],
    [
      "Partial→final stability",
      "Retraction rate and same `segment_id` continuity",
      ...groupMetrics.map(({ metrics }) => stabilityCell(metrics))
    ],
    [
      "ASR partial latency p50/p95",
      "Audio word end → first partial",
      ...groupMetrics.map(({ metrics }) => formatLatencyP50P95(metrics.partialLatency))
    ],
    [
      "ASR final latency p50/p95",
      "Speech end → final event",
      ...groupMetrics.map(({ metrics }) => formatLatencyP50P95(metrics.finalLatency))
    ],
    [
      "Projected cost/hour",
      "Measured stream time + provider add-ons",
      ...groupMetrics.map(() => PENDING)
    ],
    [
      "Fail-safe to `HOLD`",
      "Network cut / 429 / timeout > 3 s keeps manual controls active",
      ...groupMetrics.map(() => PENDING)
    ]
  ];

  const summaryHeaders = ["Replay harness metric", ...groups.map((group) => group.label)];
  const summaryRows: string[][] = [
    [
      "Reports / takes",
      ...groupMetrics.map(({ group, metrics }) => {
        const takeSuffix =
          group.takes.length > 0 ? ` (${group.takes.join(", ")})` : "";
        return `${metrics.reportCount}${takeSuffix}`;
      })
    ],
    [
      "Audio replayed",
      ...groupMetrics.map(
        ({ metrics }) =>
          `${formatNumber(metrics.audioDurationMs)} ms, ${metrics.chunksSent} chunks`
      )
    ],
    [
      "ASR frames / segments",
      ...groupMetrics.map(
        ({ metrics }) =>
          `partials=${metrics.partialFrames}, finals=${metrics.finalFrames}, segments=${metrics.uniqueSegments}, retractions=${metrics.retractedSegments}, latePartials=${metrics.latePartialsAfterFinal}, degraded=${metrics.degradedEvents}`
      )
    ],
    [
      "ASR delivery latency p50/p95",
      ...groupMetrics.map(({ metrics }) => formatLatencyP50P95(metrics.asrDeliveryLatency))
    ],
    [
      "Lexical/QA clock",
      ...groupMetrics.map(
        ({ metrics }) =>
          `evaluations=${metrics.lexicalEvaluations}, preloads=${metrics.lexicalPreloads}, undos=${metrics.lexicalUndos}, holds=${metrics.lexicalHolds}, qaPreloads=${metrics.qaPreloads}, qaOffInventory=${metrics.qaOffInventory}, processing=${formatLatencyP50P95(metrics.lexicalLatency)}`
      )
    ],
    [
      "Semantic clock",
      ...groupMetrics.map(
        ({ metrics }) =>
          `evaluations=${metrics.semanticEvaluations}, preloads=${metrics.semanticPreloads}, holds=${metrics.semanticHolds}, unknowns=${metrics.semanticUnknowns}, processing=${formatLatencyP50P95(metrics.semanticLatency)}`
      )
    ]
  ];

  return [
    "Evidence generated from `runWavReplay` reports (D-07). Unmeasured metrics stay `Pending`; latency values are measured replay timings, not vendor claims.",
    "",
    markdownTable(headers, mandatoryRows),
    "",
    "### Replay harness summary",
    "",
    markdownTable(summaryHeaders, summaryRows)
  ].join("\n");
}
