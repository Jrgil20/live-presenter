import type { AudioRole } from "../audio/streams.js";
import type { StateTransitionEvent, TranscriptUpdateEvent } from "../contracts/events.js";
import type { Manifest, QaCard } from "../contracts/manifest.js";
import type { Whitelist } from "../whitelist/whitelist.js";
import { normalizeTranscript } from "./lexical.js";

export const DEFAULT_QA_SEMANTIC_TIMEOUT_MS = 2_000;
export const DEFAULT_QA_TRANSITION_MS = 220;
const DEFAULT_FALLBACK_QA_ID = "qa_fallback";
const MAX_QA_TRACKED_SEGMENTS = 64;

const QA_STOPWORDS = new Set([
  "el",
  "la",
  "los",
  "las",
  "un",
  "una",
  "unos",
  "unas",
  "de",
  "del",
  "al",
  "en",
  "y",
  "o",
  "a",
  "que",
  "cual",
  "cuales",
  "como",
  "cuanto",
  "cuantos",
  "donde",
  "cuando",
  "quien",
  "es",
  "son",
  "se",
  "lo",
  "por",
  "para",
  "con",
  "hay",
  "the",
  "an",
  "is",
  "are",
  "of",
  "in",
  "on",
  "to",
  "for",
  "with",
  "do",
  "does",
  "what",
  "how",
  "which",
  "when",
  "where"
]);

export interface QaCardCandidate {
  readonly action: "SHOW_QA_CARD";
  readonly target_id: string;
  readonly confidence: number;
  readonly matched_pattern?: string;
  readonly source: "question_pattern" | "semantic" | "fallback_card" | "manual_hud";
}

export type QaRouteResult =
  | { readonly kind: "PRELOAD_QA"; readonly candidate: QaCardCandidate }
  | {
      readonly kind: "OFF_INVENTORY";
      readonly publicScreenChange: false;
      readonly resolution: "HUD_SUGGESTION";
      readonly hudSuggestion: string;
    }
  | {
      readonly kind: "OFF_INVENTORY";
      readonly publicScreenChange: false;
      readonly resolution: "FALLBACK_CARD";
      readonly fallbackCandidate: QaCardCandidate;
    }
  | {
      readonly kind: "HOLD_QA";
      readonly reason:
        | "EMPTY_TRANSCRIPT"
        | "DUPLICATE_PARTIAL"
        | "SEGMENT_ALREADY_TRIGGERED"
        | "FINALIZED_SEGMENT";
    }
  | { readonly kind: "MANUAL_ONLY"; readonly reason: "MIC_QA_UNAVAILABLE" };

export interface QaSemanticMatcherContext {
  readonly question: string;
  readonly qaBank: readonly QaCard[];
  readonly domainContext: string;
  readonly glossaryBias: readonly string[];
}

export type QaSemanticMatchDecision =
  | { readonly decision: "MATCH_QA"; readonly qa_id: string; readonly confidence: number }
  | { readonly decision: "OFF_INVENTORY"; readonly hud_suggestion?: string; readonly reason?: string };

export interface QaSemanticMatcher {
  match(
    context: QaSemanticMatcherContext,
    options?: { readonly signal?: AbortSignal }
  ): Promise<QaSemanticMatchDecision>;
}

export interface QaRouterOptions {
  /** Whether an isolated push-to-talk `mic_qa` stream is connected (R-AU-02/R-AU-03). */
  readonly micQaAvailable?: boolean;
  /** Optional pre-approved fallback card ID in `manifest.qa_bank` (R-CI-04). */
  readonly fallbackQaId?: string;
  readonly semanticTimeoutMs?: number;
}

export interface QaEvaluateOptions {
  readonly role?: AudioRole;
  readonly segmentId?: string;
  readonly isFinal?: boolean;
}

export interface QaEvaluateAsyncOptions extends QaEvaluateOptions {
  readonly semanticMatcher?: QaSemanticMatcher;
}

export type ManualQaSelectionResult =
  | { readonly accepted: true; readonly event: Extract<StateTransitionEvent, { type: "SHOW_QA_CARD" }> }
  | { readonly accepted: false; readonly reason: "NOT_WHITELISTED" };

interface QaSegmentState {
  lastNormalizedText: string;
  finalized: boolean;
  hasMatched: boolean;
}

function tokenize(normalized: string): string[] {
  return normalized.length === 0 ? [] : normalized.split(" ");
}

function containsTokenSequence(tokens: readonly string[], sequence: readonly string[]): boolean {
  if (sequence.length === 0 || sequence.length > tokens.length) {
    return false;
  }
  outer: for (let start = 0; start <= tokens.length - sequence.length; start += 1) {
    for (let offset = 0; offset < sequence.length; offset += 1) {
      if (tokens[start + offset] !== sequence[offset]) {
        continue outer;
      }
    }
    return true;
  }
  return false;
}

function extractContentTokens(tokens: readonly string[]): string[] {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const token of tokens) {
    if (token.length < 2 || QA_STOPWORDS.has(token) || seen.has(token)) {
      continue;
    }
    seen.add(token);
    unique.push(token);
  }
  return unique;
}

function scorePatternMatch(questionTokens: readonly string[], pattern: string): number {
  const patternTokens = tokenize(normalizeTranscript(pattern));
  if (patternTokens.length === 0) {
    return 0;
  }
  if (containsTokenSequence(questionTokens, patternTokens)) {
    return 1.0;
  }
  const patternContent = extractContentTokens(patternTokens);
  if (patternContent.length < 2) {
    return 0;
  }
  const questionSet = new Set(questionTokens);
  let matched = 0;
  for (const token of patternContent) {
    if (questionSet.has(token)) {
      matched += 1;
    }
  }
  const recall = matched / patternContent.length;
  if (matched >= 2 && recall >= 0.75) {
    return Number((0.75 + 0.2 * recall).toFixed(4));
  }
  return 0;
}

class QaSemanticTimeoutError extends Error {
  constructor() {
    super("QaSemanticMatcher timed out");
    this.name = "QaSemanticTimeoutError";
  }
}

/**
 * Isolated Q&A router for `mic_qa` push-to-talk transcripts (R-AU-01..R-AU-03,
 * R-CI-03, R-CI-04). Routes exclusively against `manifest.qa_bank` and never
 * produces node or step transitions.
 */
export class QaRouter {
  private readonly fallbackQaId: string | undefined;
  private readonly semanticTimeoutMs: number;
  private readonly segmentStates = new Map<string, QaSegmentState>();
  private micQaAvailable: boolean;

  constructor(
    private readonly manifest: Manifest,
    private readonly whitelist: Whitelist,
    options: QaRouterOptions = {}
  ) {
    this.micQaAvailable = options.micQaAvailable ?? true;
    this.semanticTimeoutMs = options.semanticTimeoutMs ?? DEFAULT_QA_SEMANTIC_TIMEOUT_MS;
    if (!Number.isFinite(this.semanticTimeoutMs) || this.semanticTimeoutMs <= 0) {
      throw new RangeError("semanticTimeoutMs must be a positive finite number");
    }
    if (options.fallbackQaId !== undefined) {
      if (!whitelist.hasQaCard(options.fallbackQaId)) {
        throw new Error(
          `Fallback Q&A card ${options.fallbackQaId} is not in the approved manifest whitelist (R-CI-03/R-CI-04)`
        );
      }
      this.fallbackQaId = options.fallbackQaId;
    } else if (whitelist.hasQaCard(DEFAULT_FALLBACK_QA_ID)) {
      this.fallbackQaId = DEFAULT_FALLBACK_QA_ID;
    }
  }

  get isMicQaAvailable(): boolean {
    return this.micQaAvailable;
  }

  setMicQaAvailable(available: boolean): void {
    this.micQaAvailable = available;
  }

  evaluateTranscript(
    frame: TranscriptUpdateEvent,
    options: Pick<QaEvaluateOptions, "role"> = {}
  ): QaRouteResult {
    return this.evaluateQuestion(frame.text, {
      ...(options.role === undefined ? {} : { role: options.role }),
      segmentId: frame.segment_id,
      isFinal: frame.is_final
    });
  }

  evaluateQuestion(transcript: string, options: QaEvaluateOptions = {}): QaRouteResult {
    const role = options.role ?? "mic_qa";
    if (role !== "mic_qa") {
      throw new Error(
        `Role isolation violation: ${role} cannot route to qa_bank (R-AU-01/R-AU-03)`
      );
    }
    if (!this.micQaAvailable) {
      return { kind: "MANUAL_ONLY", reason: "MIC_QA_UNAVAILABLE" };
    }

    const normalized = normalizeTranscript(transcript);
    const segmentId = options.segmentId;
    const isFinal = options.isFinal;
    let segment: QaSegmentState | undefined;

    if (segmentId !== undefined) {
      segment = this.segmentStates.get(segmentId);
      if (segment?.finalized === true && isFinal === false) {
        return { kind: "HOLD_QA", reason: "FINALIZED_SEGMENT" };
      }
      if (segment !== undefined && isFinal === false && normalized === segment.lastNormalizedText) {
        return { kind: "HOLD_QA", reason: "DUPLICATE_PARTIAL" };
      }
      if (segment === undefined) {
        segment = this.createSegmentState(segmentId, normalized);
      } else {
        segment.lastNormalizedText = normalized;
      }
      if (isFinal === true) {
        segment.finalized = true;
      }
      if (segment.hasMatched) {
        return { kind: "HOLD_QA", reason: "SEGMENT_ALREADY_TRIGGERED" };
      }
    }

    const tokens = tokenize(normalized);
    if (tokens.length === 0) {
      return { kind: "HOLD_QA", reason: "EMPTY_TRANSCRIPT" };
    }

    const match = this.matchQuestionPatterns(tokens);
    if (match !== undefined && this.whitelist.hasQaCard(match.qaId)) {
      if (segment !== undefined) {
        segment.hasMatched = true;
      }
      return {
        kind: "PRELOAD_QA",
        candidate: {
          action: "SHOW_QA_CARD",
          target_id: match.qaId,
          confidence: match.score,
          matched_pattern: match.pattern,
          source: "question_pattern"
        }
      };
    }

    return this.buildOffInventoryResult(transcript);
  }

  async evaluateQuestionAsync(
    transcript: string,
    options: QaEvaluateAsyncOptions = {}
  ): Promise<QaRouteResult> {
    const deterministic = this.evaluateQuestion(transcript, options);
    if (deterministic.kind !== "OFF_INVENTORY" || options.semanticMatcher === undefined) {
      return deterministic;
    }

    const controller = new AbortController();
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const timeoutError = new QaSemanticTimeoutError();
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        controller.abort();
        reject(timeoutError);
      }, this.semanticTimeoutMs);
    });

    let decision: QaSemanticMatchDecision;
    try {
      decision = await Promise.race([
        options.semanticMatcher.match(
          {
            question: transcript,
            qaBank: this.manifest.qa_bank,
            domainContext: this.manifest.meta.domain_context,
            glossaryBias: [...this.manifest.meta.glossary_bias]
          },
          { signal: controller.signal }
        ),
        timeoutPromise
      ]);
    } catch {
      return deterministic;
    } finally {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
      }
    }

    if (
      decision.decision === "MATCH_QA" &&
      this.whitelist.hasQaCard(decision.qa_id) &&
      Number.isFinite(decision.confidence) &&
      decision.confidence >= 0 &&
      decision.confidence <= 1
    ) {
      if (options.segmentId !== undefined) {
        const segment = this.segmentStates.get(options.segmentId);
        if (segment !== undefined) {
          segment.hasMatched = true;
        }
      }
      return {
        kind: "PRELOAD_QA",
        candidate: {
          action: "SHOW_QA_CARD",
          target_id: decision.qa_id,
          confidence: decision.confidence,
          source: "semantic"
        }
      };
    }

    if (
      decision.decision === "OFF_INVENTORY" &&
      decision.hud_suggestion !== undefined &&
      decision.hud_suggestion.trim().length > 0 &&
      this.fallbackQaId === undefined
    ) {
      return {
        kind: "OFF_INVENTORY",
        publicScreenChange: false,
        resolution: "HUD_SUGGESTION",
        hudSuggestion: decision.hud_suggestion.trim()
      };
    }

    return deterministic;
  }

  /**
   * Manual HUD Q&A trigger (R-AU-03, R-CI-03). Always available even when
   * `mic_qa` is absent or disabled.
   */
  selectManualQaCard(
    qaId: string,
    transitionMs: number = DEFAULT_QA_TRANSITION_MS
  ): ManualQaSelectionResult {
    if (!this.whitelist.hasQaCard(qaId)) {
      return { accepted: false, reason: "NOT_WHITELISTED" };
    }
    return {
      accepted: true,
      event: {
        type: "SHOW_QA_CARD",
        target_id: qaId,
        transition_ms: Math.max(0, transitionMs)
      }
    };
  }

  private matchQuestionPatterns(
    questionTokens: readonly string[]
  ): { readonly qaId: string; readonly pattern: string; readonly score: number } | undefined {
    let best: { readonly qaId: string; readonly pattern: string; readonly score: number; readonly length: number } | undefined;

    for (const card of this.manifest.qa_bank) {
      if (card.qa_id === this.fallbackQaId) {
        continue;
      }
      for (const pattern of card.question_patterns) {
        const score = scorePatternMatch(questionTokens, pattern);
        if (score <= 0) {
          continue;
        }
        const patternLength = normalizeTranscript(pattern).length;
        if (
          best === undefined ||
          score > best.score ||
          (score === best.score && patternLength > best.length)
        ) {
          best = { qaId: card.qa_id, pattern, score, length: patternLength };
        }
      }
    }

    return best === undefined
      ? undefined
      : { qaId: best.qaId, pattern: best.pattern, score: best.score };
  }

  private buildOffInventoryResult(question: string): QaRouteResult {
    if (this.fallbackQaId !== undefined && this.whitelist.hasQaCard(this.fallbackQaId)) {
      return {
        kind: "OFF_INVENTORY",
        publicScreenChange: false,
        resolution: "FALLBACK_CARD",
        fallbackCandidate: {
          action: "SHOW_QA_CARD",
          target_id: this.fallbackQaId,
          confidence: 0,
          source: "fallback_card"
        }
      };
    }

    return {
      kind: "OFF_INVENTORY",
      publicScreenChange: false,
      resolution: "HUD_SUGGESTION",
      hudSuggestion: `Off-inventory question for "${this.manifest.meta.title}": respond verbally or pick an approved card manually. Question: "${question.trim()}"`
    };
  }

  private createSegmentState(segmentId: string, normalizedText: string): QaSegmentState {
    if (this.segmentStates.size >= MAX_QA_TRACKED_SEGMENTS) {
      const oldestKey = this.segmentStates.keys().next().value;
      if (oldestKey !== undefined) {
        this.segmentStates.delete(oldestKey);
      }
    }
    const state: QaSegmentState = {
      lastNormalizedText: normalizedText,
      finalized: false,
      hasMatched: false
    };
    this.segmentStates.set(segmentId, state);
    return state;
  }
}
