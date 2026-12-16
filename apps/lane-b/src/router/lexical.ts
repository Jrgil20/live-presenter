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

const NEGATION_TOKENS = new Set([
  "no",
  "sin",
  "nunca",
  "tampoco",
  "jamas",
  "ni",
  "evitemos",
  "evitar",
  "not",
  "never",
  "without",
  "neither",
  "nor",
  "avoid",
  "skip",
  "dont"
]);

const PRE_NEGATION_PHRASES: readonly (readonly string[])[] = [
  ["aun", "no"],
  ["todavia", "no"],
  ["lejos", "de"],
  ["a", "diferencia", "de"],
  ["en", "vez", "de"],
  ["en", "lugar", "de"],
  ["antes", "de"],
  ["instead", "of"],
  ["rather", "than"],
  ["far", "from"],
  ["not", "yet"],
  ["don", "t"]
];

const CITATION_TOKENS = new Set([
  "digo",
  "dices",
  "dice",
  "decimos",
  "decir",
  "diciendo",
  "frase",
  "comando",
  "trigger",
  "citando",
  "cita",
  "say",
  "says",
  "saying",
  "command",
  "phrase",
  "quote",
  "quoted"
]);

const POST_DEFERRAL_TOKENS = new Set([
  "despues",
  "luego",
  "todavia",
  "aun",
  "later",
  "yet"
]);

const POST_DEFERRAL_PHRASES: readonly (readonly string[])[] = [
  ["mas", "adelante"],
  ["mas", "tarde"],
  ["al", "final"],
  ["not", "now"],
  ["not", "yet"]
];

const NARRATIVE_UNDO_PREFIXES = new Set(["para", "de", "sobre", "como"]);

const NARRATIVE_UNDO_SUFFIXES: readonly (readonly string[])[] = [
  ["en", "la"],
  ["en", "el"],
  ["en", "los"],
  ["en", "las"],
  ["a", "las"],
  ["a", "los"],
  ["al", "pasado"],
  ["en", "su"]
];

const RHETORICAL_SINGLE_TOKENS = new Set(["acaso", "quien", "quienes"]);

const RHETORICAL_PHRASES: readonly (readonly string[])[] = [
  ["por", "que"],
  ["para", "que"],
  ["se", "imaginan"],
  ["no", "creen"],
  ["que", "pasaria", "si"],
  ["why", "would"],
  ["who", "cares"],
  ["who", "wants"],
  ["what", "if"]
];

const INTERROGATIVE_STARTERS = new Set([
  "cual",
  "como",
  "que",
  "donde",
  "cuando",
  "cuanto",
  "what",
  "how",
  "which",
  "where",
  "when"
]);

const NEGATION_WINDOW = 8;
const CITATION_WINDOW = 3;
const DEFERRAL_WINDOW = 4;

export function normalizeTranscript(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Replaces quoted spans with a neutral placeholder before normalization so
 * cited commands such as `"volver atrás"` or `'volver atrás'` do not fire,
 * while preserving English contractions like `don't` and `let's`.
 */
function maskQuotedSpans(raw: string): string {
  return raw
    .replace(/"[^"]*"/g, " quotedspan ")
    .replace(/“[^”]*”/g, " quotedspan ")
    .replace(/«[^»]*»/g, " quotedspan ")
    .replace(/‘[^’]*’/g, " quotedspan ")
    .replace(/`[^`]*`/g, " quotedspan ")
    .replace(/(^|[\s([{])'([^']+)'(?=[\s.,;:!?)\]}]|$)/g, "$1 quotedspan ");
}

function tokenize(normalized: string): string[] {
  return normalized.length === 0 ? [] : normalized.split(" ");
}

function containsSequence(
  tokens: readonly string[],
  sequence: readonly string[],
  from: number,
  toExclusive: number
): boolean {
  if (sequence.length === 0 || toExclusive - from < sequence.length) {
    return false;
  }
  outer: for (let start = from; start <= toExclusive - sequence.length; start += 1) {
    for (let offset = 0; offset < sequence.length; offset += 1) {
      if (tokens[start + offset] !== sequence[offset]) {
        continue outer;
      }
    }
    return true;
  }
  return false;
}

function hasRhetoricalMarker(tokens: readonly string[]): boolean {
  for (const token of tokens) {
    if (RHETORICAL_SINGLE_TOKENS.has(token)) {
      return true;
    }
  }
  for (const phrase of RHETORICAL_PHRASES) {
    if (containsSequence(tokens, phrase, 0, tokens.length)) {
      return true;
    }
  }
  return false;
}

function isBlockedByContext(
  tokens: readonly string[],
  start: number,
  end: number,
  options: { readonly isUndo: boolean; readonly hasQuestionMark: boolean; readonly phraseTokens: readonly string[] }
): boolean {
  const negStart = Math.max(0, start - NEGATION_WINDOW);
  for (let index = negStart; index < start; index += 1) {
    if (NEGATION_TOKENS.has(tokens[index] ?? "")) {
      return true;
    }
  }
  for (const phrase of PRE_NEGATION_PHRASES) {
    if (containsSequence(tokens, phrase, negStart, start)) {
      return true;
    }
  }

  const citeStart = Math.max(0, start - CITATION_WINDOW);
  for (let index = citeStart; index < start; index += 1) {
    if (CITATION_TOKENS.has(tokens[index] ?? "")) {
      return true;
    }
  }

  const deferEnd = Math.min(tokens.length, end + DEFERRAL_WINDOW);
  for (let index = end; index < deferEnd; index += 1) {
    if (POST_DEFERRAL_TOKENS.has(tokens[index] ?? "")) {
      return true;
    }
  }
  for (const phrase of POST_DEFERRAL_PHRASES) {
    if (containsSequence(tokens, phrase, end, deferEnd)) {
      return true;
    }
  }

  if (options.isUndo) {
    if (start > 0 && NARRATIVE_UNDO_PREFIXES.has(tokens[start - 1] ?? "")) {
      return true;
    }
    const suffixEnd = Math.min(tokens.length, end + 2);
    for (const suffix of NARRATIVE_UNDO_SUFFIXES) {
      if (containsSequence(tokens, suffix, end, suffixEnd)) {
        return true;
      }
    }
  }

  if (options.hasQuestionMark) {
    const firstPhraseToken = options.phraseTokens[0] ?? "";
    if (!INTERROGATIVE_STARTERS.has(firstPhraseToken)) {
      return true;
    }
  }

  return false;
}

function matchPhrase(
  tokens: readonly string[],
  phraseTokens: readonly string[],
  options: { readonly isUndo: boolean; readonly hasQuestionMark: boolean }
): number | null {
  if (phraseTokens.length === 0 || phraseTokens.length > tokens.length) {
    return null;
  }
  outer: for (let start = 0; start <= tokens.length - phraseTokens.length; start += 1) {
    for (let offset = 0; offset < phraseTokens.length; offset += 1) {
      if (tokens[start + offset] !== phraseTokens[offset]) {
        continue outer;
      }
    }
    const end = start + phraseTokens.length;
    if (
      isBlockedByContext(tokens, start, end, {
        isUndo: options.isUndo,
        hasQuestionMark: options.hasQuestionMark,
        phraseTokens
      })
    ) {
      continue;
    }
    return start;
  }
  return null;
}

/**
 * Fast lexical lane (R-RT-02/R-RT-06/R-RT-09, R-AU-01).
 * Visual advances are returned as PRELOAD candidates only; confirmation lives in Lane A HUD.
 * Explicit UNDO executes immediately unless quoted, cited, negated, rhetorical or narrative.
 */
export function matchLexicalDecision(
  manifest: Manifest,
  whitelist: Whitelist,
  transcript: string,
  activeNodeId?: string,
  activeStepIndex = 0
): LexicalDecision {
  const unquoted = maskQuotedSpans(transcript);
  const hasQuestionMark = /[?¿]/.test(unquoted);
  const tokens = tokenize(normalizeTranscript(unquoted));
  if (tokens.length === 0 || hasRhetoricalMarker(tokens)) {
    return { kind: "HOLD" };
  }

  for (const trigger of manifest.meta.voice_triggers) {
    const phraseTokens = tokenize(normalizeTranscript(trigger.phrase));
    const isUndo = trigger.action === "UNDO_LAST_TRANSITION";
    if (matchPhrase(tokens, phraseTokens, { isUndo, hasQuestionMark }) === null) {
      continue;
    }
    if (isUndo) {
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
      const phraseTokens = tokenize(normalizeTranscript(phrase));
      if (matchPhrase(tokens, phraseTokens, { isUndo: false, hasQuestionMark }) === null) {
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
          const phraseTokens = tokenize(normalizeTranscript(phrase));
          if (
            matchPhrase(tokens, phraseTokens, { isUndo: false, hasQuestionMark }) !== null &&
            whitelist.hasStep(activeNodeId, stepIndex)
          ) {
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
