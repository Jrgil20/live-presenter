import type { ActiveStateSyncEvent } from "../contracts/events.js";
import type { Manifest } from "../contracts/manifest.js";
import { ActiveStateSyncTracker, type ActiveStateSyncResult } from "../state/active-state-sync.js";
import type { Whitelist } from "../whitelist/whitelist.js";
import { matchLexicalDecision } from "./lexical.js";
import {
  buildRouterProviderContext,
  parseRouterProviderDecision,
  type RouterProvider,
  type RouterProviderContext
} from "./router-provider.js";

export const DEFAULT_TRANSITION_COOLDOWN_MS = 1_200;
export const DEFAULT_UNDO_BLACKLIST_MS = 9_000;
export const DEFAULT_SEMANTIC_TIMEOUT_MS = 2_500;

export type RouterLane = "lexical" | "semantic";

export interface RouterEngineOptions {
  readonly now?: () => number;
  readonly cooldownMs?: number;
  readonly undoBlacklistMs?: number;
  readonly semanticTimeoutMs?: number;
}

export type RouterCandidate =
  | {
      readonly action: "GOTO_NODE";
      readonly target_id: string;
      readonly phrase?: string;
      readonly confidence?: number;
      readonly source: "voice_trigger" | "node_trigger" | "semantic";
    }
  | {
      readonly action: "REVEAL_STEP";
      readonly target_id: string;
      readonly step_index: number;
      readonly phrase?: string;
      readonly confidence?: number;
      readonly source: "voice_trigger" | "step_trigger" | "semantic";
    };

export type RouterResult =
  | { readonly kind: "HOLD"; readonly lane: RouterLane; readonly reason: string }
  | { readonly kind: "UNKNOWN"; readonly lane: "semantic"; readonly reason?: string }
  | {
      readonly kind: "UNDO";
      readonly lane: "lexical";
      readonly phrase: string;
      readonly reverted_node_id?: string;
    }
  | { readonly kind: "PRELOAD"; readonly lane: RouterLane; readonly candidate: RouterCandidate };

export interface RouterSessionState {
  readonly activeNodeId?: string;
  readonly activeStepIndex: number;
  readonly pinned: boolean;
  readonly activeQaId?: string;
  readonly undoNodeId?: string;
  readonly cooldownUntilMs: number;
}

export interface RouterEvaluateOptions {
  readonly atMs?: number;
}

class RouterProviderTimeoutError extends Error {
  constructor() {
    super("RouterProvider timed out");
    this.name = "RouterProviderTimeoutError";
  }
}

/**
 * Lane B stability controller (R-RT-02…R-RT-11, D-01/D-02):
 * - accepts authoritative active state from Lane A (`ACTIVE_STATE_SYNC`)
 * - runs the lexical lane and optional semantic `RouterProvider`
 * - applies cooldown, UNDO blacklist, pin suppression, whitelist gate and
 *   fail-safe `HOLD` on provider errors/timeouts
 * - returns PRELOAD candidates only; confirmation remains in Lane A HUD
 */
export class RouterEngine {
  private readonly tracker: ActiveStateSyncTracker;
  private readonly now: () => number;
  private readonly cooldownMs: number;
  private readonly undoBlacklistMs: number;
  private readonly semanticTimeoutMs: number;
  private readonly blacklistUntilByNode = new Map<string, number>();

  private activeNodeId: string | undefined;
  private activeStepIndex = 0;
  private pinned = false;
  private activeQaId: string | undefined;
  private undoNodeId: string | undefined;
  private cooldownUntilMs = 0;

  constructor(
    private readonly manifest: Manifest,
    private readonly whitelist: Whitelist,
    options: RouterEngineOptions = {}
  ) {
    this.now = options.now ?? Date.now;
    this.cooldownMs = options.cooldownMs ?? DEFAULT_TRANSITION_COOLDOWN_MS;
    this.undoBlacklistMs = options.undoBlacklistMs ?? DEFAULT_UNDO_BLACKLIST_MS;
    this.semanticTimeoutMs = options.semanticTimeoutMs ?? DEFAULT_SEMANTIC_TIMEOUT_MS;
    if (!Number.isFinite(this.cooldownMs) || this.cooldownMs < 0) {
      throw new RangeError("cooldownMs must be a non-negative finite number");
    }
    if (!Number.isFinite(this.undoBlacklistMs) || this.undoBlacklistMs < 0) {
      throw new RangeError("undoBlacklistMs must be a non-negative finite number");
    }
    if (!Number.isFinite(this.semanticTimeoutMs) || this.semanticTimeoutMs <= 0) {
      throw new RangeError("semanticTimeoutMs must be a positive finite number");
    }
    this.tracker = new ActiveStateSyncTracker(whitelist);
  }

  getState(): RouterSessionState {
    return {
      ...(this.activeNodeId === undefined ? {} : { activeNodeId: this.activeNodeId }),
      activeStepIndex: this.activeStepIndex,
      pinned: this.pinned,
      ...(this.activeQaId === undefined ? {} : { activeQaId: this.activeQaId }),
      ...(this.undoNodeId === undefined ? {} : { undoNodeId: this.undoNodeId }),
      cooldownUntilMs: this.cooldownUntilMs
    };
  }

  applyActiveStateSync(event: ActiveStateSyncEvent, atMs: number = this.now()): ActiveStateSyncResult {
    const result = this.tracker.apply(event);
    if (!result.accepted) {
      return result;
    }
    const hadState = this.activeNodeId !== undefined;
    const stateChanged =
      hadState &&
      (this.activeNodeId !== event.active_node_id || this.activeStepIndex !== event.active_step_index);
    if (stateChanged) {
      this.cooldownUntilMs = Math.max(this.cooldownUntilMs, atMs + this.cooldownMs);
    }
    this.activeNodeId = event.active_node_id;
    this.activeStepIndex = event.active_step_index;
    this.pinned = event.pinned;
    this.activeQaId = event.active_qa_id;
    this.undoNodeId = event.undo_node_id;
    if (event.undo_node_id !== undefined) {
      this.blacklistNode(event.undo_node_id, atMs);
    }
    return result;
  }

  noteTransitionCompleted(atMs: number = this.now()): void {
    this.cooldownUntilMs = Math.max(this.cooldownUntilMs, atMs + this.cooldownMs);
  }

  blacklistNode(nodeId: string, atMs: number = this.now()): void {
    const existing = this.blacklistUntilByNode.get(nodeId) ?? 0;
    this.blacklistUntilByNode.set(nodeId, Math.max(existing, atMs + this.undoBlacklistMs));
  }

  isInCooldown(atMs: number = this.now()): boolean {
    return atMs < this.cooldownUntilMs;
  }

  isBlacklisted(nodeId: string, atMs: number = this.now()): boolean {
    const until = this.blacklistUntilByNode.get(nodeId);
    if (until === undefined) {
      return false;
    }
    if (until <= atMs) {
      this.blacklistUntilByNode.delete(nodeId);
      return false;
    }
    return true;
  }

  evaluateLexical(transcript: string, options: RouterEvaluateOptions = {}): RouterResult {
    const atMs = options.atMs ?? this.now();
    const decision = matchLexicalDecision(
      this.manifest,
      this.whitelist,
      transcript,
      this.activeNodeId,
      this.activeStepIndex
    );

    if (decision.kind === "HOLD") {
      return { kind: "HOLD", lane: "lexical", reason: "NO_MATCH" };
    }
    if (decision.kind === "UNDO") {
      const revertedNodeId = this.activeNodeId;
      if (revertedNodeId !== undefined) {
        this.blacklistNode(revertedNodeId, atMs);
      }
      return {
        kind: "UNDO",
        lane: "lexical",
        phrase: decision.phrase,
        ...(revertedNodeId === undefined ? {} : { reverted_node_id: revertedNodeId })
      };
    }

    if (this.pinned) {
      return { kind: "HOLD", lane: "lexical", reason: "PINNED" };
    }

    if (decision.candidate.action === "GOTO_NODE") {
      const targetId = decision.candidate.target_id;
      if (!this.whitelist.hasNode(targetId)) {
        return { kind: "HOLD", lane: "lexical", reason: "NOT_WHITELISTED" };
      }
      const suppression = this.suppressionReason(targetId, atMs);
      if (suppression !== undefined) {
        return { kind: "HOLD", lane: "lexical", reason: suppression };
      }
      return {
        kind: "PRELOAD",
        lane: "lexical",
        candidate: {
          action: "GOTO_NODE",
          target_id: targetId,
          phrase: decision.candidate.phrase,
          source: decision.candidate.source
        }
      };
    }

    const targetId = decision.candidate.target_id;
    const stepIndex = decision.candidate.step_index;
    if (!this.whitelist.hasNode(targetId) || !this.whitelist.hasStep(targetId, stepIndex)) {
      return { kind: "HOLD", lane: "lexical", reason: "NOT_WHITELISTED" };
    }
    const suppression = this.suppressionReason(targetId, atMs);
    if (suppression !== undefined) {
      return { kind: "HOLD", lane: "lexical", reason: suppression };
    }
    return {
      kind: "PRELOAD",
      lane: "lexical",
      candidate: {
        action: "REVEAL_STEP",
        target_id: targetId,
        step_index: stepIndex,
        phrase: decision.candidate.phrase,
        source: decision.candidate.source
      }
    };
  }

  async evaluateSemantic(
    provider: RouterProvider,
    transcriptSentences: readonly string[],
    options: RouterEvaluateOptions = {}
  ): Promise<RouterResult> {
    const atMs = options.atMs ?? this.now();
    if (this.pinned) {
      return { kind: "HOLD", lane: "semantic", reason: "PINNED" };
    }
    if (this.isInCooldown(atMs)) {
      return { kind: "HOLD", lane: "semantic", reason: "COOLDOWN" };
    }
    const context = this.buildSemanticContext(transcriptSentences);
    if (context.transcriptWindow.length === 0) {
      return { kind: "HOLD", lane: "semantic", reason: "NO_TRANSCRIPT" };
    }

    let rawDecision: unknown;
    const controller = new AbortController();
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    const timeoutError = new RouterProviderTimeoutError();
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        controller.abort();
        reject(timeoutError);
      }, this.semanticTimeoutMs);
    });

    try {
      const providerPromise = provider.decide(context, { signal: controller.signal });
      rawDecision = await Promise.race([providerPromise, timeoutPromise]);
    } catch (error) {
      return {
        kind: "HOLD",
        lane: "semantic",
        reason: error === timeoutError ? "PROVIDER_TIMEOUT" : "PROVIDER_ERROR"
      };
    } finally {
      if (timeoutId !== undefined) {
        clearTimeout(timeoutId);
      }
    }

    const decision = parseRouterProviderDecision(rawDecision);
    if (decision === null) {
      return { kind: "HOLD", lane: "semantic", reason: "INVALID_PROVIDER_DECISION" };
    }
    if (decision.decision === "HOLD") {
      return { kind: "HOLD", lane: "semantic", reason: decision.reason ?? "HOLD" };
    }
    if (decision.decision === "UNKNOWN") {
      return {
        kind: "UNKNOWN",
        lane: "semantic",
        ...(decision.reason === undefined ? {} : { reason: decision.reason })
      };
    }

    if (decision.decision === "ADVANCE_NODE") {
      const targetId = decision.target_id;
      if (!this.whitelist.hasNode(targetId)) {
        return { kind: "HOLD", lane: "semantic", reason: "NOT_WHITELISTED" };
      }
      const suppression = this.suppressionReason(targetId, atMs);
      if (suppression !== undefined) {
        return { kind: "HOLD", lane: "semantic", reason: suppression };
      }
      return {
        kind: "PRELOAD",
        lane: "semantic",
        candidate: {
          action: "GOTO_NODE",
          target_id: targetId,
          confidence: decision.confidence,
          source: "semantic"
        }
      };
    }

    const targetNodeId = decision.target_id ?? this.activeNodeId;
    if (targetNodeId === undefined) {
      return { kind: "HOLD", lane: "semantic", reason: "NO_ACTIVE_NODE" };
    }
    if (this.activeNodeId === undefined || targetNodeId !== this.activeNodeId) {
      return { kind: "HOLD", lane: "semantic", reason: "NOT_ACTIVE_NODE" };
    }
    if (!this.whitelist.hasNode(targetNodeId) || !this.whitelist.hasStep(targetNodeId, decision.step_index)) {
      return { kind: "HOLD", lane: "semantic", reason: "NOT_WHITELISTED" };
    }
    const suppression = this.suppressionReason(targetNodeId, atMs);
    if (suppression !== undefined) {
      return { kind: "HOLD", lane: "semantic", reason: suppression };
    }
    return {
      kind: "PRELOAD",
      lane: "semantic",
      candidate: {
        action: "REVEAL_STEP",
        target_id: targetNodeId,
        step_index: decision.step_index,
        confidence: decision.confidence,
        source: "semantic"
      }
    };
  }

  buildSemanticContext(transcriptSentences: readonly string[]): RouterProviderContext {
    return buildRouterProviderContext(this.manifest, {
      transcriptSentences,
      ...(this.activeNodeId === undefined ? {} : { activeNodeId: this.activeNodeId }),
      activeStepIndex: this.activeStepIndex
    });
  }

  private suppressionReason(targetNodeId: string, atMs: number): string | undefined {
    if (this.isBlacklisted(targetNodeId, atMs)) {
      return "UNDO_BLACKLIST";
    }
    if (this.isInCooldown(atMs)) {
      return "COOLDOWN";
    }
    return undefined;
  }
}
