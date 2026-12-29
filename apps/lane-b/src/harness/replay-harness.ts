import {
  DEFAULT_ASR_LANGUAGE_HINT,
  createAsrStartOptionsFromManifest,
  type AsrLanguageHint,
  type AsrProvider,
  type AsrProviderStatus
} from "../asr/asr-provider.js";
import { PCM_SAMPLE_RATE_HZ, samplesForDurationMs } from "../audio/pcm.js";
import type { AudioRole } from "../audio/streams.js";
import { decodeWavPcm16Mono } from "../audio/wav.js";
import { createWhitelist, type Manifest, type TranscriptUpdateEvent } from "@live-presenter/contracts";
import { normalizeTranscript } from "../router/lexical.js";
import { QaRouter, type QaRouteResult } from "../router/qa-router.js";
import { RouterEngine, type RouterResult } from "../router/router-engine.js";
import type { RouterProvider } from "../router/router-provider.js";

export const DEFAULT_REPLAY_CHUNK_MS = 50;
export const DEFAULT_REPLAY_PACING = 1.0;

export interface ReplayClock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export function createSystemReplayClock(): ReplayClock {
  return {
    now: () => performance.now(),
    sleep: (ms) =>
      ms <= 0 ? Promise.resolve() : new Promise<void>((resolve) => setTimeout(resolve, ms))
  };
}

/** Deterministic clock for offline tests: `sleep(ms)` advances virtual time immediately. */
export class VirtualReplayClock implements ReplayClock {
  private currentMs: number;
  readonly sleepsMs: number[] = [];

  constructor(initialMs = 0) {
    this.currentMs = initialMs;
  }

  now(): number {
    return this.currentMs;
  }

  advance(ms: number): void {
    if (ms > 0) {
      this.currentMs += ms;
    }
  }

  async sleep(ms: number): Promise<void> {
    if (ms > 0) {
      // Flush pending microtasks from the current tick before advancing virtual time.
      await new Promise<void>((resolve) => setImmediate(resolve));
      this.sleepsMs.push(ms);
      this.currentMs += ms;
    }
  }
}

export interface ReplayFrameRecord {
  readonly frame: TranscriptUpdateEvent;
  readonly receivedAtMs: number;
  readonly audioOffsetMs: number;
  readonly sinceLastChunkSentMs: number;
  readonly lexicalDurationMs: number;
  readonly lexicalResult?: RouterResult;
  readonly qaResult?: QaRouteResult;
}

export interface ReplaySemanticRecord {
  readonly segmentId: string;
  readonly transcript: string;
  readonly startedAtMs: number;
  readonly durationMs: number;
  readonly result: RouterResult;
}

export interface ReplayStatusRecord {
  readonly atMs: number;
  readonly audioOffsetMs: number;
  readonly status: AsrProviderStatus;
}

export interface LatencySummary {
  readonly count: number;
  readonly p50Ms: number | null;
  readonly p95Ms: number | null;
  readonly maxMs: number | null;
}

export interface ReplayReport {
  readonly role: AudioRole;
  readonly providerLabel: string;
  readonly audioDurationMs: number;
  readonly chunksSent: number;
  readonly chunkDurationMs: number;
  readonly pacingMultiplier: number;
  readonly elapsedMs: number;
  readonly asrMetrics: {
    readonly partialFrames: number;
    readonly finalFrames: number;
    readonly uniqueSegments: number;
    readonly retractedSegments: number;
    readonly latePartialsAfterFinal: number;
    readonly degradedEvents: number;
    readonly deliveryLatency: LatencySummary;
  };
  readonly lexicalMetrics: {
    readonly evaluations: number;
    readonly preloads: number;
    readonly undos: number;
    readonly holds: number;
    readonly qaPreloads: number;
    readonly qaOffInventory: number;
    readonly processingLatency: LatencySummary;
  };
  readonly semanticMetrics: {
    readonly evaluations: number;
    readonly preloads: number;
    readonly holds: number;
    readonly unknowns: number;
    readonly processingLatency: LatencySummary;
  };
  readonly statusHistory: readonly ReplayStatusRecord[];
  readonly frames: readonly ReplayFrameRecord[];
  readonly semanticDecisions: readonly ReplaySemanticRecord[];
}

export interface WavReplayOptions {
  readonly wavBytes: Uint8Array;
  readonly manifest: Manifest;
  readonly provider: AsrProvider;
  readonly providerLabel?: string;
  readonly semanticProvider?: RouterProvider;
  readonly role?: AudioRole;
  readonly languageHint?: AsrLanguageHint;
  readonly chunkDurationMs?: number;
  readonly pacingMultiplier?: number;
  readonly drainWaitMs?: number;
  readonly clock?: ReplayClock;
  readonly activeNodeId?: string;
  readonly activeStepIndex?: number;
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

interface SegmentStabilityTracker {
  lastPartialNormalized: string | undefined;
  finalized: boolean;
  retracted: boolean;
}

/**
 * Replays a PCM16 mono 16 kHz WAV buffer into any `AsrProvider` at configurable
 * pacing (default `1.0×`), recording timestamped frames and strictly separating
 * ASR, lexical router and semantic router clocks (D-07).
 */
export async function runWavReplay(options: WavReplayOptions): Promise<ReplayReport> {
  const decoded = decodeWavPcm16Mono(options.wavBytes);
  const role: AudioRole = options.role ?? "mic_presenter";
  const chunkDurationMs = options.chunkDurationMs ?? DEFAULT_REPLAY_CHUNK_MS;
  const pacingMultiplier = options.pacingMultiplier ?? DEFAULT_REPLAY_PACING;
  const drainWaitMs = options.drainWaitMs ?? 0;
  const clock = options.clock ?? createSystemReplayClock();
  const languageHint = options.languageHint ?? DEFAULT_ASR_LANGUAGE_HINT;
  const providerLabel = options.providerLabel ?? "unknown";

  if (!Number.isFinite(chunkDurationMs) || chunkDurationMs <= 0) {
    throw new RangeError("chunkDurationMs must be a positive finite number");
  }
  if (!Number.isFinite(pacingMultiplier) || pacingMultiplier < 0) {
    throw new RangeError("pacingMultiplier must be a non-negative finite number");
  }

  const whitelist = createWhitelist(options.manifest);
  const routerEngine = new RouterEngine(options.manifest, whitelist, { now: () => clock.now() });
  const initialNodeId = options.activeNodeId ?? options.manifest.nodes[0]?.topic_id;
  if (initialNodeId !== undefined) {
    routerEngine.applyActiveStateSync(
      {
        type: "ACTIVE_STATE_SYNC",
        state_version: 0,
        active_node_id: initialNodeId,
        active_step_index: options.activeStepIndex ?? 0,
        pinned: false
      },
      clock.now()
    );
  }
  const qaRouter = new QaRouter(options.manifest, whitelist, { micQaAvailable: true });

  const statusHistory: ReplayStatusRecord[] = [];
  const frames: ReplayFrameRecord[] = [];
  const semanticDecisions: ReplaySemanticRecord[] = [];
  const pendingSemanticJobs: Array<Promise<void>> = [];
  const finalizedSentences: string[] = [];

  const segmentTrackers = new Map<string, SegmentStabilityTracker>();
  let latePartialsAfterFinal = 0;
  let degradedEvents = 0;

  let pushedSamples = 0;
  let lastChunkSentAtMs = clock.now();
  const currentAudioOffsetMs = (): number => (pushedSamples / PCM_SAMPLE_RATE_HZ) * 1000;

  const unbindStatusToRouter = routerEngine.bindAsrProvider(options.provider);
  const unbindStatusLog = options.provider.onStatus((status) => {
    if (status.state === "degraded") {
      degradedEvents += 1;
    }
    statusHistory.push({
      atMs: clock.now(),
      audioOffsetMs: currentAudioOffsetMs(),
      status
    });
  });

  const unbindTranscript = options.provider.onTranscript((frame) => {
    // 1. ASR clock captured BEFORE running lexical or semantic routing.
    const receivedAtMs = clock.now();
    const audioOffsetMs = currentAudioOffsetMs();
    const sinceLastChunkSentMs = Math.max(0, receivedAtMs - lastChunkSentAtMs);

    const normalized = normalizeTranscript(frame.text);
    let tracker = segmentTrackers.get(frame.segment_id);
    if (tracker === undefined) {
      tracker = { lastPartialNormalized: undefined, finalized: false, retracted: false };
      segmentTrackers.set(frame.segment_id, tracker);
    }
    if (!frame.is_final) {
      if (tracker.finalized) {
        latePartialsAfterFinal += 1;
      } else {
        if (
          tracker.lastPartialNormalized !== undefined &&
          tracker.lastPartialNormalized.length > 0 &&
          !normalized.startsWith(tracker.lastPartialNormalized)
        ) {
          tracker.retracted = true;
        }
        tracker.lastPartialNormalized = normalized;
      }
    } else {
      if (
        tracker.lastPartialNormalized !== undefined &&
        tracker.lastPartialNormalized.length > 0 &&
        !normalized.startsWith(tracker.lastPartialNormalized)
      ) {
        tracker.retracted = true;
      }
      tracker.finalized = true;
    }

    // 2. Lexical / Q&A router clock measured independently of ASR clock.
    const lexicalStartMs = clock.now();
    let lexicalResult: RouterResult | undefined;
    let qaResult: QaRouteResult | undefined;
    if (role === "mic_presenter") {
      lexicalResult = routerEngine.evaluateTranscript(frame, { atMs: receivedAtMs, role });
    } else {
      qaResult = qaRouter.evaluateTranscript(frame, { role });
    }
    const lexicalDurationMs = Math.max(0, clock.now() - lexicalStartMs);

    frames.push({
      frame,
      receivedAtMs,
      audioOffsetMs,
      sinceLastChunkSentMs,
      lexicalDurationMs,
      ...(lexicalResult === undefined ? {} : { lexicalResult }),
      ...(qaResult === undefined ? {} : { qaResult })
    });

    // 3. Semantic router clock measured independently on finalized presenter utterances.
    if (
      role === "mic_presenter" &&
      frame.is_final &&
      options.semanticProvider !== undefined &&
      frame.text.trim().length > 0
    ) {
      finalizedSentences.push(frame.text);
      if (finalizedSentences.length > 8) {
        finalizedSentences.shift();
      }
      const sentenceSnapshot = [...finalizedSentences];
      const semanticProvider = options.semanticProvider;
      const semanticStartMs = clock.now();
      const job = routerEngine
        .evaluateSemantic(semanticProvider, sentenceSnapshot, { atMs: semanticStartMs, role })
        .then((result) => {
          semanticDecisions.push({
            segmentId: frame.segment_id,
            transcript: frame.text,
            startedAtMs: semanticStartMs,
            durationMs: Math.max(0, clock.now() - semanticStartMs),
            result
          });
        });
      pendingSemanticJobs.push(job);
    }
  });

  const startedAtMs = clock.now();
  const chunkSamples = samplesForDurationMs(chunkDurationMs, PCM_SAMPLE_RATE_HZ);
  let chunksSent = 0;

  try {
    await options.provider.start(
      createAsrStartOptionsFromManifest(options.manifest.meta, languageHint)
    );

    for (let offset = 0; offset < decoded.samples.length; offset += chunkSamples) {
      const end = Math.min(decoded.samples.length, offset + chunkSamples);
      const chunk = decoded.samples.subarray(offset, end);
      const chunkMs = (chunk.length / PCM_SAMPLE_RATE_HZ) * 1000;
      lastChunkSentAtMs = clock.now();
      pushedSamples = end;
      options.provider.pushAudioChunk(chunk);
      chunksSent += 1;

      if (pacingMultiplier > 0 && end < decoded.samples.length) {
        const targetSleepMs = chunkMs / pacingMultiplier;
        await clock.sleep(targetSleepMs);
      }
    }

    await options.provider.flush?.();

    if (drainWaitMs > 0) {
      await clock.sleep(drainWaitMs);
    }
    await Promise.all(pendingSemanticJobs);
  } finally {
    await options.provider.stop();
    unbindTranscript();
    unbindStatusLog();
    unbindStatusToRouter();
  }

  const elapsedMs = Math.max(0, clock.now() - startedAtMs);
  let retractedSegments = 0;
  for (const tracker of segmentTrackers.values()) {
    if (tracker.retracted) {
      retractedSegments += 1;
    }
  }

  let preloads = 0;
  let undos = 0;
  let holds = 0;
  let qaPreloads = 0;
  let qaOffInventory = 0;
  for (const record of frames) {
    if (record.lexicalResult !== undefined) {
      if (record.lexicalResult.kind === "PRELOAD") preloads += 1;
      else if (record.lexicalResult.kind === "UNDO") undos += 1;
      else if (record.lexicalResult.kind === "HOLD") holds += 1;
    }
    if (record.qaResult !== undefined) {
      if (record.qaResult.kind === "PRELOAD_QA") qaPreloads += 1;
      else if (record.qaResult.kind === "OFF_INVENTORY") qaOffInventory += 1;
    }
  }

  let semanticPreloads = 0;
  let semanticHolds = 0;
  let semanticUnknowns = 0;
  for (const decision of semanticDecisions) {
    if (decision.result.kind === "PRELOAD") semanticPreloads += 1;
    else if (decision.result.kind === "HOLD") semanticHolds += 1;
    else if (decision.result.kind === "UNKNOWN") semanticUnknowns += 1;
  }

  return {
    role,
    providerLabel,
    audioDurationMs: decoded.durationMs,
    chunksSent,
    chunkDurationMs,
    pacingMultiplier,
    elapsedMs,
    asrMetrics: {
      partialFrames: frames.filter((item) => !item.frame.is_final).length,
      finalFrames: frames.filter((item) => item.frame.is_final).length,
      uniqueSegments: segmentTrackers.size,
      retractedSegments,
      latePartialsAfterFinal,
      degradedEvents,
      deliveryLatency: summarizeLatency(frames.map((item) => item.sinceLastChunkSentMs))
    },
    lexicalMetrics: {
      evaluations: frames.length,
      preloads,
      undos,
      holds,
      qaPreloads,
      qaOffInventory,
      processingLatency: summarizeLatency(frames.map((item) => item.lexicalDurationMs))
    },
    semanticMetrics: {
      evaluations: semanticDecisions.length,
      preloads: semanticPreloads,
      holds: semanticHolds,
      unknowns: semanticUnknowns,
      processingLatency: summarizeLatency(semanticDecisions.map((item) => item.durationMs))
    },
    statusHistory,
    frames,
    semanticDecisions
  };
}

export function formatReplayReportJson(report: ReplayReport, pretty = true): string {
  return JSON.stringify(report, null, pretty ? 2 : undefined);
}

export function formatReplayReportConsole(report: ReplayReport): string {
  const fmt = (value: number | null): string => (value === null ? "n/a" : `${value} ms`);
  return [
    `[Replay Harness] provider=${report.providerLabel} role=${report.role}`,
    `  audio: ${report.audioDurationMs.toFixed(1)} ms | chunks=${report.chunksSent} (${report.chunkDurationMs} ms) | pacing=${report.pacingMultiplier}x | elapsed=${report.elapsedMs.toFixed(1)} ms`,
    `  ASR clock: partials=${report.asrMetrics.partialFrames} finals=${report.asrMetrics.finalFrames} segments=${report.asrMetrics.uniqueSegments} retractions=${report.asrMetrics.retractedSegments} latePartials=${report.asrMetrics.latePartialsAfterFinal} degraded=${report.asrMetrics.degradedEvents} | p50=${fmt(report.asrMetrics.deliveryLatency.p50Ms)} p95=${fmt(report.asrMetrics.deliveryLatency.p95Ms)}`,
    `  Lexical/QA clock: evals=${report.lexicalMetrics.evaluations} preloads=${report.lexicalMetrics.preloads} undos=${report.lexicalMetrics.undos} holds=${report.lexicalMetrics.holds} qaPreloads=${report.lexicalMetrics.qaPreloads} qaOffInventory=${report.lexicalMetrics.qaOffInventory} | p50=${fmt(report.lexicalMetrics.processingLatency.p50Ms)} p95=${fmt(report.lexicalMetrics.processingLatency.p95Ms)}`,
    `  Semantic clock: evals=${report.semanticMetrics.evaluations} preloads=${report.semanticMetrics.preloads} holds=${report.semanticMetrics.holds} unknowns=${report.semanticMetrics.unknowns} | p50=${fmt(report.semanticMetrics.processingLatency.p50Ms)} p95=${fmt(report.semanticMetrics.processingLatency.p95Ms)}`
  ].join("\n");
}
