import type { Manifest } from "../contracts/manifest.js";
import type { Whitelist } from "../whitelist/whitelist.js";

export type LexicalDecision =
  | { kind: "HOLD" }
  | { kind: "UNDO"; phrase: string }
  | {
      kind: "PRELOAD";
      candidate:
        | { action: "GOTO_NODE"; target_id: string; phrase: string; source: "voice_trigger" | "node_trigger" }
        | { action: "REVEAL_STEP"; target_id: string; step_index: number; phrase: string; source: "voice_trigger" | "step_trigger" };
    };

const NEGATION_TOKENS = new Set(["no", "sin", "nunca", "tampoco", "jamas"]);
const NEGATION_WINDOW = 5;

export function normalizeTranscript(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(normalized: string): string[] {
  return normalized.length === 0 ? [] : normalized.split(" ");
}

function matchPhrase(tokens: string[], phraseTokens: string[]): number | null {
  if (phraseTokens.length === 0 || phraseTokens.length > tokens.length) {
    return null;
  }
  outer: for (let start = 0; start <= tokens.length - phraseTokens.length; start += 1) {
    for (let offset = 0; offset < phraseTokens.length; offset += 1) {
      if (tokens[start + offset] !== phraseTokens[offset]) {
        continue outer;
      }
    }
    const windowStart = Math.max(0, start - NEGATION_WINDOW);
    for (let index = windowStart; index < start; index += 1) {
      if (NEGATION_TOKENS.has(tokens[index] ?? "")) {
        return null;
      }
    }
    return start;
  }
  return null;
}

/**
 * Fast lexical lane (R-RT-02/R-RT-06/R-RT-09).
 * Visual advances are returned as PRELOAD candidates only; confirmation lives in Lane A HUD.
 * Explicit UNDO executes immediately.
 */
export function matchLexicalDecision(
  manifest: Manifest,
  whitelist: Whitelist,
  transcript: string,
  activeNodeId?: string,
  activeStepIndex = 0
): LexicalDecision {
  const tokens = tokenize(normalizeTranscript(transcript));
  if (tokens.length === 0) {
    return { kind: "HOLD" };
  }

  for (const trigger of manifest.meta.voice_triggers) {
    if (matchPhrase(tokens, tokenize(normalizeTranscript(trigger.phrase))) === null) {
      continue;
    }
    if (trigger.action === "UNDO_LAST_TRANSITION") {
      return { kind: "UNDO", phrase: trigger.phrase };
    }
    if (trigger.action === "GOTO_NODE") {
      if (trigger.target_id !== undefined && whitelist.hasNode(trigger.target_id)) {
        return {
          kind: "PRELOAD",
          candidate: { action: "GOTO_NODE", target_id: trigger.target_id, phrase: trigger.phrase, source: "voice_trigger" }
        };
      }
      continue;
    }
    if (activeNodeId === undefined || !whitelist.hasNode(activeNodeId)) {
      continue;
    }
    const activeNode = whitelist.getNode(activeNodeId);
    const nextIndex =
      activeNode === undefined
        ? -1
        : activeStepIndex >= 0 && activeStepIndex < activeNode.steps.length
          ? activeStepIndex
          : -1;
    if (nextIndex >= 0 && whitelist.hasStep(activeNodeId, nextIndex)) {
      return {
        kind: "PRELOAD",
        candidate: { action: "REVEAL_STEP", target_id: activeNodeId, step_index: nextIndex, phrase: trigger.phrase, source: "voice_trigger" }
      };
    }
  }

  for (const node of manifest.nodes) {
    for (const phrase of node.trigger_phrases) {
      if (matchPhrase(tokens, tokenize(normalizeTranscript(phrase))) === null) {
        continue;
      }
      if (!whitelist.hasNode(node.topic_id)) {
        continue;
      }
      if (node.topic_id === activeNodeId) {
        break;
      }
      return {
        kind: "PRELOAD",
        candidate: { action: "GOTO_NODE", target_id: node.topic_id, phrase, source: "node_trigger" }
      };
    }
  }

  if (activeNodeId !== undefined) {
    const activeNode = whitelist.getNode(activeNodeId);
    if (activeNode !== undefined) {
      for (let stepIndex = 0; stepIndex < activeNode.steps.length; stepIndex += 1) {
        const step = activeNode.steps[stepIndex];
        if (step === undefined) {
          continue;
        }
        for (const phrase of step.trigger_phrases ?? []) {
          if (matchPhrase(tokens, tokenize(normalizeTranscript(phrase))) !== null && whitelist.hasStep(activeNodeId, stepIndex)) {
            return {
              kind: "PRELOAD",
              candidate: { action: "REVEAL_STEP", target_id: activeNodeId, step_index: stepIndex, phrase, source: "step_trigger" }
            };
          }
        }
      }
    }
  }

  return { kind: "HOLD" };
}
