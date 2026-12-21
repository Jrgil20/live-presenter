import type { Manifest } from "@live-presenter/contracts";

export interface RouterWindowSentence {
  readonly text: string;
  readonly weight: number;
}

export interface RouterNodeSummary {
  readonly topic_id: string;
  readonly title: string;
  readonly semantic_anchors: readonly string[];
}

export interface RouterStepSummary {
  readonly step_index: number;
  readonly step_id: string;
}

export interface RouterProviderContext {
  readonly transcriptWindow: readonly RouterWindowSentence[];
  readonly activeNodeId?: string;
  readonly activeStepIndex: number;
  readonly pendingSteps: readonly RouterStepSummary[];
  readonly preferStepReveal: boolean;
  readonly manifestSummary: readonly RouterNodeSummary[];
  readonly domainContext: string;
  readonly glossaryBias: readonly string[];
}

export interface RouterProviderCallOptions {
  readonly signal?: AbortSignal;
}

export type RouterProviderDecision =
  | { decision: "ADVANCE_NODE"; target_id: string; confidence: number }
  | { decision: "REVEAL_STEP"; target_id?: string; step_index: number; confidence: number }
  | { decision: "HOLD"; reason?: string }
  | { decision: "UNKNOWN"; reason?: string };

export interface RouterProvider {
  decide(
    context: RouterProviderContext,
    options?: RouterProviderCallOptions
  ): Promise<RouterProviderDecision>;
}

const SLIDING_WEIGHTS: Record<number, readonly number[]> = {
  1: [0.5],
  2: [0.3, 0.5],
  3: [0.2, 0.3, 0.5]
};

/**
 * R-RT-04: keep the last three sentences and weight the most recent one most
 * heavily (0.2 / 0.3 / 0.5).
 */
export function buildSlidingWindow(sentences: readonly string[]): RouterWindowSentence[] {
  const cleaned = sentences.map((sentence) => sentence.trim()).filter((sentence) => sentence.length > 0);
  const window = cleaned.slice(-3);
  const weights = SLIDING_WEIGHTS[window.length] ?? [];
  return window.map((text, index) => ({
    text,
    weight: weights[index] ?? 0
  }));
}

export interface RouterContextInput {
  readonly transcriptSentences: readonly string[];
  readonly activeNodeId?: string;
  readonly activeStepIndex?: number;
}

/**
 * Builds the structured context passed to the semantic `RouterProvider`
 * (R-CI-05). Pending steps encode local step priority (R-RT-08).
 */
export function buildRouterProviderContext(
  manifest: Manifest,
  input: RouterContextInput
): RouterProviderContext {
  const activeStepIndex =
    input.activeStepIndex !== undefined && Number.isInteger(input.activeStepIndex) && input.activeStepIndex >= 0
      ? input.activeStepIndex
      : 0;
  const activeNode =
    input.activeNodeId === undefined
      ? undefined
      : manifest.nodes.find((node) => node.topic_id === input.activeNodeId);

  const pendingSteps: RouterStepSummary[] =
    activeNode === undefined
      ? []
      : activeNode.steps.slice(activeStepIndex).map((step, offset) => ({
          step_index: activeStepIndex + offset,
          step_id: step.step_id
        }));

  return {
    transcriptWindow: buildSlidingWindow(input.transcriptSentences),
    ...(input.activeNodeId === undefined ? {} : { activeNodeId: input.activeNodeId }),
    activeStepIndex,
    pendingSteps,
    preferStepReveal: pendingSteps.length > 0,
    manifestSummary: manifest.nodes.map((node) => ({
      topic_id: node.topic_id,
      title: node.title,
      semantic_anchors: [...node.semantic_anchors]
    })),
    domainContext: manifest.meta.domain_context,
    glossaryBias: [...manifest.meta.glossary_bias]
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isConfidence(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

/**
 * Validates untrusted structured JSON returned by a semantic provider/model.
 * Malformed output returns `null` so the caller can fail safe to `HOLD`
 * (R-RT-02, R-RT-10).
 */
export function parseRouterProviderDecision(raw: unknown): RouterProviderDecision | null {
  if (!isRecord(raw)) {
    return null;
  }
  const decision = raw.decision;
  if (decision === "ADVANCE_NODE") {
    if (!isNonEmptyString(raw.target_id) || !isConfidence(raw.confidence)) {
      return null;
    }
    return { decision, target_id: raw.target_id, confidence: raw.confidence };
  }
  if (decision === "REVEAL_STEP") {
    if (!isConfidence(raw.confidence)) {
      return null;
    }
    if (typeof raw.step_index !== "number" || !Number.isInteger(raw.step_index) || raw.step_index < 0) {
      return null;
    }
    if (raw.target_id !== undefined && !isNonEmptyString(raw.target_id)) {
      return null;
    }
    return {
      decision,
      ...(raw.target_id === undefined ? {} : { target_id: raw.target_id }),
      step_index: raw.step_index,
      confidence: raw.confidence
    };
  }
  if (decision === "HOLD" || decision === "UNKNOWN") {
    if (raw.reason !== undefined && typeof raw.reason !== "string") {
      return null;
    }
    return {
      decision,
      ...(raw.reason === undefined ? {} : { reason: raw.reason })
    };
  }
  return null;
}
