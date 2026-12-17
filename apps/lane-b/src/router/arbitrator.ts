import type {
  ActiveStateSyncEvent,
  ManualOverrideEvent,
  StateTransitionEvent,
  TranscriptUpdateEvent
} from "@live-presenter/contracts";
import type { ActiveStateSyncResult } from "../state/active-state-sync.js";
import type { TransitionTrace, TransitionTraceRecordResult } from "../trace/transition-trace.js";
import type {
  ManualOverrideResult,
  RouterCandidate,
  RouterEngine,
  RouterLane,
  RouterResult
} from "./router-engine.js";
import type { RouterProvider } from "./router-provider.js";

export interface SuggestionTicket {
  readonly suggestionId: string;
  readonly utteranceId: string;
  readonly lane: RouterLane;
  readonly candidate: RouterCandidate;
  readonly originStateVersion: number;
  readonly originUndoEpoch: number;
  readonly createdAtMs: number;
}

export type ArbitratedLexicalResult =
  | { readonly kind: "PRELOAD"; readonly ticket: SuggestionTicket; readonly result: Extract<RouterResult, { kind: "PRELOAD" }> }
  | { readonly kind: "UNDO"; readonly result: Extract<RouterResult, { kind: "UNDO" }> }
  | { readonly kind: "HOLD"; readonly result: Extract<RouterResult, { kind: "HOLD" }> };

export type ArbitratedSemanticResult =
  | { readonly kind: "PRELOAD"; readonly ticket: SuggestionTicket; readonly result: Extract<RouterResult, { kind: "PRELOAD" }> }
  | { readonly kind: "UNKNOWN"; readonly result: Extract<RouterResult, { kind: "UNKNOWN" }> }
  | { readonly kind: "HOLD"; readonly result: Extract<RouterResult, { kind: "HOLD" }> };

export type SuggestionValidationResult =
  | { readonly valid: true; readonly ticket: SuggestionTicket }
  | {
      readonly valid: false;
      readonly reason:
        | "UNKNOWN_SUGGESTION"
        | "ALREADY_ACCEPTED"
        | "RETRACTED"
        | "INVALIDATED_BY_UNDO"
        | "STALE_STATE_VERSION"
        | "PINNED"
        | "UNDO_BLACKLIST"
        | "COOLDOWN";
    };

export type ExecutedTransitionResult =
  | { readonly recorded: true; readonly completedAtMs: number }
  | {
      readonly recorded: false;
      readonly reason:
        | "UNKNOWN_SUGGESTION"
        | "ALREADY_ACCEPTED"
        | "RETRACTED"
        | "INVALIDATED_BY_UNDO"
        | "STALE_STATE_VERSION"
        | "PINNED"
        | "UNDO_BLACKLIST"
        | "COOLDOWN"
        | "INVALID_EVENT_TYPE"
        | "NOT_WHITELISTED";
    };

interface TicketRecord {
  readonly ticket: SuggestionTicket;
  accepted: boolean;
  retracted: boolean;
}

const MAX_UTTERANCE_RECORDS = 128;

/**
 * B6 Lane B utterance arbitrator and executed transition trace coordinator
 * (`R-SC-06`, `R-RT-05`, `R-RT-07`, `D-01`, `D6`).
 *
 * - Never duplicates Lane A's visual state authority: active visual state
 *   changes arrive exclusively via `applyActiveStateSync`.
 * - Arbitrates competing lexical and semantic candidates for one utterance so
 *   at most one actionable outcome is emitted per utterance.
 * - Accepts valid delayed suggestions beyond 900 ms while rejecting any
 *   suggestion invalidated by an intervening UNDO or state version change.
 * - Starts the 1,200 ms post-transition cooldown when the transition completes
 *   and records ONLY executed `STATE_TRANSITION` events into `TransitionTrace`.
 */
export class UtteranceArbitrator {
  private readonly now: () => number;
  private readonly resolvedUtterances = new Set<string>();
  private readonly ticketsById = new Map<string, TicketRecord>();
  private readonly activeTicketByUtterance = new Map<string, string>();

  private stateVersion = -1;
  private undoEpoch = 0;
  private nextSuggestionSeq = 1;

  constructor(
    private readonly engine: RouterEngine,
    private readonly trace: TransitionTrace,
    options: { readonly now?: () => number } = {}
  ) {
    this.now = options.now ?? Date.now;
  }

  get currentStateVersion(): number {
    return this.stateVersion;
  }

  get currentUndoEpoch(): number {
    return this.undoEpoch;
  }

  applyActiveStateSync(
    event: ActiveStateSyncEvent,
    atMs: number = this.now()
  ): ActiveStateSyncResult {
    const result = this.engine.applyActiveStateSync(event, atMs);
    if (result.accepted) {
      this.stateVersion = result.stateVersion;
      if (event.undo_node_id !== undefined) {
        this.undoEpoch += 1;
      }
    }
    return result;
  }

  applyManualOverride(
    event: ManualOverrideEvent,
    atMs: number = this.now()
  ): ManualOverrideResult {
    const result = this.engine.applyManualOverride(event, atMs);
    if (result.accepted && result.action === "UNDO_LAST_TRANSITION") {
      this.undoEpoch += 1;
    }
    return result;
  }

  evaluateLexicalFrame(
    frame: TranscriptUpdateEvent,
    options: { readonly atMs?: number } = {}
  ): ArbitratedLexicalResult {
    const atMs = options.atMs ?? this.now();
    const result = this.engine.evaluateTranscript(frame, { atMs, role: "mic_presenter" });

    if (result.kind === "UNDO") {
      this.undoEpoch += 1;
      this.markUtteranceResolved(frame.segment_id);
      return { kind: "UNDO", result };
    }

    if (result.kind === "PRELOAD") {
      if (this.resolvedUtterances.has(frame.segment_id)) {
        return {
          kind: "HOLD",
          result: { kind: "HOLD", lane: "lexical", reason: "UTTERANCE_ALREADY_RESOLVED" }
        };
      }
      const ticket = this.issueTicket(frame.segment_id, "lexical", result.candidate, atMs);
      this.markUtteranceResolved(frame.segment_id);
      return { kind: "PRELOAD", ticket, result };
    }

    if (result.kind === "HOLD" && result.reason === "PARTIAL_RETRACTED") {
      const activeId = this.activeTicketByUtterance.get(frame.segment_id);
      if (activeId !== undefined) {
        const record = this.ticketsById.get(activeId);
        if (record !== undefined) {
          record.retracted = true;
        }
        this.activeTicketByUtterance.delete(frame.segment_id);
      }
    }

    return {
      kind: "HOLD",
      result: result.kind === "HOLD" ? result : { kind: "HOLD", lane: "lexical", reason: "NO_MATCH" }
    };
  }

  async evaluateSemanticUtterance(
    utteranceId: string,
    provider: RouterProvider,
    transcriptSentences: readonly string[],
    options: { readonly startedAtMs?: number; readonly completedAtMs?: number } = {}
  ): Promise<ArbitratedSemanticResult> {
    if (this.resolvedUtterances.has(utteranceId)) {
      return {
        kind: "HOLD",
        result: { kind: "HOLD", lane: "semantic", reason: "UTTERANCE_ALREADY_RESOLVED" }
      };
    }

    const originStateVersion = this.stateVersion;
    const originUndoEpoch = this.undoEpoch;
    const startedAtMs = options.startedAtMs ?? this.now();

    const result = await this.engine.evaluateSemantic(provider, transcriptSentences, {
      atMs: startedAtMs,
      role: "mic_presenter"
    });

    const completedAtMs = options.completedAtMs ?? this.now();

    if (result.kind === "HOLD") {
      return { kind: "HOLD", result };
    }
    if (result.kind === "UNKNOWN") {
      return { kind: "UNKNOWN", result };
    }
    if (result.kind !== "PRELOAD") {
      return {
        kind: "HOLD",
        result: { kind: "HOLD", lane: "semantic", reason: "UNSUPPORTED_RESULT" }
      };
    }

    // Never expire a suggestion solely for exceeding 900 ms (D6); invalidate
    // only on actual intervening UNDO, state change, competing resolution or
    // active suppression (pin/blacklist/cooldown).
    if (this.undoEpoch !== originUndoEpoch) {
      return {
        kind: "HOLD",
        result: { kind: "HOLD", lane: "semantic", reason: "INVALIDATED_BY_UNDO" }
      };
    }
    if (this.stateVersion !== originStateVersion) {
      return {
        kind: "HOLD",
        result: { kind: "HOLD", lane: "semantic", reason: "STALE_STATE_VERSION" }
      };
    }
    if (this.resolvedUtterances.has(utteranceId)) {
      return {
        kind: "HOLD",
        result: { kind: "HOLD", lane: "semantic", reason: "UTTERANCE_ALREADY_RESOLVED" }
      };
    }
    if (this.engine.getState().pinned) {
      return {
        kind: "HOLD",
        result: { kind: "HOLD", lane: "semantic", reason: "PINNED" }
      };
    }
    if (this.engine.isBlacklisted(result.candidate.target_id, completedAtMs)) {
      return {
        kind: "HOLD",
        result: { kind: "HOLD", lane: "semantic", reason: "UNDO_BLACKLIST" }
      };
    }
    if (this.engine.isInCooldown(completedAtMs)) {
      return {
        kind: "HOLD",
        result: { kind: "HOLD", lane: "semantic", reason: "COOLDOWN" }
      };
    }

    const ticket = this.issueTicket(utteranceId, "semantic", result.candidate, completedAtMs);
    this.markUtteranceResolved(utteranceId);
    return { kind: "PRELOAD", ticket, result };
  }

  validateSuggestion(
    suggestionId: string,
    atMs: number = this.now()
  ): SuggestionValidationResult {
    const record = this.ticketsById.get(suggestionId);
    if (record === undefined) {
      return { valid: false, reason: "UNKNOWN_SUGGESTION" };
    }
    if (record.accepted) {
      return { valid: false, reason: "ALREADY_ACCEPTED" };
    }
    if (record.retracted) {
      return { valid: false, reason: "RETRACTED" };
    }
    if (this.undoEpoch !== record.ticket.originUndoEpoch) {
      return { valid: false, reason: "INVALIDATED_BY_UNDO" };
    }
    if (this.stateVersion !== record.ticket.originStateVersion) {
      return { valid: false, reason: "STALE_STATE_VERSION" };
    }
    if (this.engine.getState().pinned) {
      return { valid: false, reason: "PINNED" };
    }
    if (this.engine.isBlacklisted(record.ticket.candidate.target_id, atMs)) {
      return { valid: false, reason: "UNDO_BLACKLIST" };
    }
    if (this.engine.isInCooldown(atMs)) {
      return { valid: false, reason: "COOLDOWN" };
    }
    return { valid: true, ticket: record.ticket };
  }

  /**
   * Records an executed `STATE_TRANSITION` in `TransitionTrace` (`R-SC-06`)
   * and starts the 1,200 ms post-transition cooldown at `completedAtMs`
   * (`R-RT-05`, `D6`).
   */
  recordExecutedTransition(
    event: StateTransitionEvent,
    options: { readonly suggestionId?: string; readonly completedAtMs?: number } = {}
  ): ExecutedTransitionResult {
    const completedAtMs = options.completedAtMs ?? this.now();

    if (options.suggestionId !== undefined) {
      const validation = this.validateSuggestion(options.suggestionId, completedAtMs);
      if (!validation.valid) {
        return { recorded: false, reason: validation.reason };
      }
      const record = this.ticketsById.get(options.suggestionId);
      if (record !== undefined) {
        record.accepted = true;
      }
    }

    const traceResult: TransitionTraceRecordResult = this.trace.record(event);
    if (!traceResult.recorded) {
      return { recorded: false, reason: traceResult.reason };
    }

    this.engine.noteTransitionCompleted(completedAtMs);
    return { recorded: true, completedAtMs };
  }

  private issueTicket(
    utteranceId: string,
    lane: RouterLane,
    candidate: RouterCandidate,
    createdAtMs: number
  ): SuggestionTicket {
    const suggestionId = `sug_${String(this.nextSuggestionSeq).padStart(4, "0")}`;
    this.nextSuggestionSeq += 1;
    const ticket: SuggestionTicket = {
      suggestionId,
      utteranceId,
      lane,
      candidate,
      originStateVersion: this.stateVersion,
      originUndoEpoch: this.undoEpoch,
      createdAtMs
    };
    if (this.ticketsById.size >= MAX_UTTERANCE_RECORDS) {
      const oldestKey = this.ticketsById.keys().next().value;
      if (oldestKey !== undefined) {
        this.ticketsById.delete(oldestKey);
      }
    }
    this.ticketsById.set(suggestionId, { ticket, accepted: false, retracted: false });
    this.activeTicketByUtterance.set(utteranceId, suggestionId);
    return ticket;
  }

  private markUtteranceResolved(utteranceId: string): void {
    if (this.resolvedUtterances.size >= MAX_UTTERANCE_RECORDS) {
      const oldestKey = this.resolvedUtterances.values().next().value;
      if (oldestKey !== undefined) {
        this.resolvedUtterances.delete(oldestKey);
      }
    }
    this.resolvedUtterances.add(utteranceId);
  }
}
