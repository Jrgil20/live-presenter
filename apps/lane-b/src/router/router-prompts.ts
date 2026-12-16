import type { QaSemanticMatcherContext } from "./qa-router.js";
import type { RouterProviderContext } from "./router-provider.js";

/**
 * System prompt for the contextual semantic lane (`R-CI-01`, `R-CI-05`,
 * `R-RT-02..R-RT-08`, `R-AU-05`). Instructs the model to return a single
 * strict JSON object with explicit abstention (`HOLD` / `UNKNOWN`).
 */
export function buildSemanticRouterSystemPrompt(): string {
  return [
    "You are the semantic stability router for Live Presenter under the Zero Unseen Flows invariant.",
    "Return ONLY one JSON object matching one of these exact shapes, with no prose or Markdown:",
    '- {"decision":"ADVANCE_NODE","target_id":"<whitelisted topic_id>","confidence":0.85}',
    '- {"decision":"REVEAL_STEP","target_id":"<activeNodeId>","step_index":0,"confidence":0.70}',
    '- {"decision":"HOLD","reason":"<short reason>"}',
    '- {"decision":"UNKNOWN","reason":"<short reason>"}',
    "Hard rules:",
    "1. Closed inventory: target_id MUST be an exact topic_id from manifestSummary; step_index MUST be an exact step_index from pendingSteps of activeNodeId. Never invent IDs.",
    "2. Abstain on doubt: inconclusive speech, passing mentions, or rambling MUST return HOLD. Off-domain topics MUST return UNKNOWN.",
    "3. Polarity & trap filter: negated, ironic, counterfactual, deferred (e.g. 'aún no', 'más adelante', 'a diferencia de'), quoted/cited, or rhetorical questions MUST return HOLD.",
    "4. Sliding window: transcriptWindow is ordered oldest->newest with weights [0.2, 0.3, 0.5]; prioritize the highest-weight latest thought unit.",
    "5. Local step priority: when preferStepReveal is true and pendingSteps is non-empty, prefer REVEAL_STEP on activeNodeId (~0.62+ confidence) over jumping to a different node (>0.78 confidence).",
    "6. Domain anchoring: use domainContext and glossaryBias to resolve polysemy and bilingual Spanish/English code-switching."
  ].join("\n");
}

export function buildSemanticRouterUserPrompt(context: RouterProviderContext): string {
  return JSON.stringify(
    {
      domainContext: context.domainContext,
      glossaryBias: context.glossaryBias,
      activeNodeId: context.activeNodeId ?? null,
      activeStepIndex: context.activeStepIndex,
      preferStepReveal: context.preferStepReveal,
      pendingSteps: context.pendingSteps,
      transcriptWindow: context.transcriptWindow,
      manifestSummary: context.manifestSummary
    },
    null,
    2
  );
}

/**
 * System prompt for the optional Q&A semantic matcher (`R-AU-02`, `R-CI-03`,
 * `R-CI-04`). Matches audience questions only to whitelisted `qa_bank` IDs.
 */
export function buildQaSemanticSystemPrompt(): string {
  return [
    "You are the Q&A matcher for Live Presenter under Zero Unseen Flows.",
    "Return ONLY one JSON object matching one of these exact shapes, with no prose or Markdown:",
    '- {"decision":"MATCH_QA","qa_id":"<whitelisted qa_id>","confidence":0.85}',
    '- {"decision":"OFF_INVENTORY","reason":"<short reason>"}',
    "Hard rules:",
    "1. Closed inventory: qa_id MUST be an exact qa_id from qaBank. Never invent a card or answer.",
    "2. If the audience question is not clearly answered by one of the approved qaBank entries, return OFF_INVENTORY.",
    "3. Anchor domain terms using domainContext and glossaryBias; expect Spanish/English code-switching."
  ].join("\n");
}

export function buildQaSemanticUserPrompt(context: QaSemanticMatcherContext): string {
  return JSON.stringify(
    {
      domainContext: context.domainContext,
      glossaryBias: context.glossaryBias,
      question: context.question,
      qaBank: context.qaBank.map((card) => ({
        qa_id: card.qa_id,
        title: card.card_payload.title,
        question_patterns: card.question_patterns
      }))
    },
    null,
    2
  );
}
