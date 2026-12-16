export type LabeledCorpusCategory =
  | "literal_trigger"
  | "paraphrase"
  | "negation"
  | "deferred"
  | "quoted_or_cited"
  | "code_switching"
  | "rhetorical_question"
  | "unknown_topic";

export type ExpectedLexicalOutcome =
  | "HOLD"
  | "UNDO"
  | {
      readonly kind: "PRELOAD";
      readonly action: "GOTO_NODE" | "REVEAL_STEP";
      readonly target_id: string;
      readonly step_index?: number;
    };

export type ExpectedSemanticOutcome =
  | "HOLD"
  | "UNKNOWN"
  | {
      readonly kind: "PRELOAD";
      readonly action: "GOTO_NODE" | "REVEAL_STEP";
      readonly target_id: string;
      readonly step_index?: number;
    };

export interface LabeledTranscriptCase {
  readonly id: string;
  readonly category: LabeledCorpusCategory;
  readonly transcript: string;
  readonly activeNodeId: string;
  readonly activeStepIndex: number;
  readonly expectedLexical: ExpectedLexicalOutcome;
  readonly expectedSemantic: ExpectedSemanticOutcome;
  readonly notes: string;
}

/**
 * B1 labeled transcript corpus against `examples/manifest.example.json`.
 * Expected actions and abstentions are defined independently of rule tuning
 * across literal triggers, paraphrases, negations, deferred mentions,
 * quoted/cited commands, ES/EN code-switching, rhetorical questions and
 * unknown/out-of-domain topics.
 */
export const LABELED_TRANSCRIPT_CORPUS: readonly LabeledTranscriptCase[] = [
  // Literal triggers
  {
    id: "lit_goto_metrics",
    category: "literal_trigger",
    transcript: "Veamos los números",
    activeNodeId: "node_arch",
    activeStepIndex: 0,
    expectedLexical: { kind: "PRELOAD", action: "GOTO_NODE", target_id: "node_metrics" },
    expectedSemantic: { kind: "PRELOAD", action: "GOTO_NODE", target_id: "node_metrics" },
    notes: "Direct MVP voice trigger for node_metrics"
  },
  {
    id: "lit_reveal_step",
    category: "literal_trigger",
    transcript: "siguiente punto",
    activeNodeId: "node_intro",
    activeStepIndex: 0,
    expectedLexical: { kind: "PRELOAD", action: "REVEAL_STEP", target_id: "node_intro", step_index: 0 },
    expectedSemantic: { kind: "PRELOAD", action: "REVEAL_STEP", target_id: "node_intro", step_index: 0 },
    notes: "Direct MVP voice trigger for next pending step"
  },
  {
    id: "lit_undo_genuine",
    category: "literal_trigger",
    transcript: "volver atrás",
    activeNodeId: "node_metrics",
    activeStepIndex: 0,
    expectedLexical: "UNDO",
    expectedSemantic: "HOLD",
    notes: "Genuine UNDO command executes immediately"
  },
  {
    id: "lit_undo_polite",
    category: "literal_trigger",
    transcript: "perdón, volver atrás un segundo",
    activeNodeId: "node_metrics",
    activeStepIndex: 0,
    expectedLexical: "UNDO",
    expectedSemantic: "HOLD",
    notes: "Genuine spoken UNDO with natural filler"
  },
  {
    id: "lit_node_arch",
    category: "literal_trigger",
    transcript: "ahora pasemos a la arquitectura del sistema",
    activeNodeId: "node_problem",
    activeStepIndex: 1,
    expectedLexical: { kind: "PRELOAD", action: "GOTO_NODE", target_id: "node_arch" },
    expectedSemantic: { kind: "PRELOAD", action: "GOTO_NODE", target_id: "node_arch" },
    notes: "Node trigger_phrases match for node_arch"
  },
  {
    id: "lit_step_router",
    category: "literal_trigger",
    transcript: "¿Cómo funciona el router?",
    activeNodeId: "node_arch",
    activeStepIndex: 1,
    expectedLexical: { kind: "PRELOAD", action: "REVEAL_STEP", target_id: "node_arch", step_index: 1 },
    expectedSemantic: { kind: "PRELOAD", action: "REVEAL_STEP", target_id: "node_arch", step_index: 1 },
    notes: "Manifest interrogative step trigger remains valid"
  },

  // Paraphrases (lexical must abstain; semantic handles them)
  {
    id: "para_metrics_budget",
    category: "paraphrase",
    transcript: "revisemos las cifras de rendimiento y presupuesto de tiempo",
    activeNodeId: "node_arch",
    activeStepIndex: 3,
    expectedLexical: "HOLD",
    expectedSemantic: { kind: "PRELOAD", action: "GOTO_NODE", target_id: "node_metrics" },
    notes: "Paraphrased jump to node_metrics without literal trigger"
  },
  {
    id: "para_two_stage_design",
    category: "paraphrase",
    transcript: "expliquemos el diseño en dos tiempos offline y en vivo",
    activeNodeId: "node_problem",
    activeStepIndex: 2,
    expectedLexical: "HOLD",
    expectedSemantic: { kind: "PRELOAD", action: "GOTO_NODE", target_id: "node_arch" },
    notes: "Paraphrased jump to node_arch without literal trigger"
  },

  // Negations and counterfactuals (R-RT-06)
  {
    id: "neg_aun_no_numeros",
    category: "negation",
    transcript: "aún no veamos los números",
    activeNodeId: "node_arch",
    activeStepIndex: 0,
    expectedLexical: "HOLD",
    expectedSemantic: "HOLD",
    notes: "Explicit B3 requirement: negated trigger must HOLD"
  },
  {
    id: "neg_hoy_no_metricas",
    category: "negation",
    transcript: "hoy todavía no vamos siquiera a entrar en métricas de costos",
    activeNodeId: "node_arch",
    activeStepIndex: 0,
    expectedLexical: "HOLD",
    expectedSemantic: "HOLD",
    notes: "Longer clause negation before single-word trigger"
  },
  {
    id: "neg_counterfactual_arch",
    category: "negation",
    transcript: "a diferencia de la arquitectura anterior, esto no improvisa",
    activeNodeId: "node_problem",
    activeStepIndex: 0,
    expectedLexical: "HOLD",
    expectedSemantic: "HOLD",
    notes: "Counterfactual mention must HOLD"
  },
  {
    id: "neg_todavia_no_step",
    category: "negation",
    transcript: "todavía no pasemos al siguiente punto",
    activeNodeId: "node_intro",
    activeStepIndex: 0,
    expectedLexical: "HOLD",
    expectedSemantic: "HOLD",
    notes: "Negated step reveal must HOLD"
  },

  // Deferred mentions (proposal & competitive review traps)
  {
    id: "def_numeros_mas_adelante",
    category: "deferred",
    transcript: "veamos los números… más adelante",
    activeNodeId: "node_arch",
    activeStepIndex: 0,
    expectedLexical: "HOLD",
    expectedSemantic: "HOLD",
    notes: "Deferred trigger must not jump prematurely"
  },
  {
    id: "def_arch_despues",
    category: "deferred",
    transcript: "pasemos a la arquitectura después de cerrar el contexto",
    activeNodeId: "node_problem",
    activeStepIndex: 0,
    expectedLexical: "HOLD",
    expectedSemantic: "HOLD",
    notes: "Postponed node trigger must HOLD"
  },

  // Quoted, cited and narrative UNDO traps
  {
    id: "quote_undo_double",
    category: "quoted_or_cited",
    transcript: 'cuando digo "volver atrás" el sistema revierte el cambio',
    activeNodeId: "node_metrics",
    activeStepIndex: 0,
    expectedLexical: "HOLD",
    expectedSemantic: "HOLD",
    notes: "Double-quoted UNDO phrase must not execute UNDO"
  },
  {
    id: "quote_undo_single",
    category: "quoted_or_cited",
    transcript: "el comando 'volver atrás' activa la lista negra",
    activeNodeId: "node_metrics",
    activeStepIndex: 0,
    expectedLexical: "HOLD",
    expectedSemantic: "HOLD",
    notes: "Single-quoted UNDO phrase must not execute UNDO"
  },
  {
    id: "quote_undo_guillemets",
    category: "quoted_or_cited",
    transcript: "«volver atrás» sirve para deshacer un salto",
    activeNodeId: "node_metrics",
    activeStepIndex: 0,
    expectedLexical: "HOLD",
    expectedSemantic: "HOLD",
    notes: "Guillemet-quoted UNDO phrase must not execute UNDO"
  },
  {
    id: "cited_undo_unquoted",
    category: "quoted_or_cited",
    transcript: "la frase volver atrás activa un bloqueo temporal",
    activeNodeId: "node_metrics",
    activeStepIndex: 0,
    expectedLexical: "HOLD",
    expectedSemantic: "HOLD",
    notes: "Unquoted spoken citation of UNDO must not execute UNDO"
  },
  {
    id: "narrative_undo_historia",
    category: "quoted_or_cited",
    transcript: "para volver atrás en la historia de las presentaciones estáticas",
    activeNodeId: "node_problem",
    activeStepIndex: 0,
    expectedLexical: "HOLD",
    expectedSemantic: "HOLD",
    notes: "Narrative idiom must not execute UNDO"
  },

  // ES/EN code-switching (R-AU-05)
  {
    id: "cs_positive_metrics",
    category: "code_switching",
    transcript: "ahora en el pipeline con cold-start, veamos los números",
    activeNodeId: "node_arch",
    activeStepIndex: 0,
    expectedLexical: { kind: "PRELOAD", action: "GOTO_NODE", target_id: "node_metrics" },
    expectedSemantic: { kind: "PRELOAD", action: "GOTO_NODE", target_id: "node_metrics" },
    notes: "Bilingual ES/EN utterance with positive voice trigger"
  },
  {
    id: "cs_positive_step",
    category: "code_switching",
    transcript: "for the RouterProvider fallback, siguiente punto please",
    activeNodeId: "node_arch",
    activeStepIndex: 1,
    expectedLexical: { kind: "PRELOAD", action: "REVEAL_STEP", target_id: "node_arch", step_index: 1 },
    expectedSemantic: { kind: "PRELOAD", action: "REVEAL_STEP", target_id: "node_arch", step_index: 1 },
    notes: "Mixed ES/EN step advance"
  },
  {
    id: "cs_negated_metrics",
    category: "code_switching",
    transcript: "in this framework don't veamos los números yet",
    activeNodeId: "node_arch",
    activeStepIndex: 0,
    expectedLexical: "HOLD",
    expectedSemantic: "HOLD",
    notes: "English negation/deferral around Spanish trigger must HOLD"
  },
  {
    id: "cs_genuine_undo",
    category: "code_switching",
    transcript: "wait, sorry, volver atrás for a second",
    activeNodeId: "node_metrics",
    activeStepIndex: 0,
    expectedLexical: "UNDO",
    expectedSemantic: "HOLD",
    notes: "Genuine UNDO in mixed ES/EN speech"
  },
  {
    id: "cs_quoted_undo",
    category: "code_switching",
    transcript: 'in the HUD docs "volver atrás" triggers a blacklist',
    activeNodeId: "node_metrics",
    activeStepIndex: 0,
    expectedLexical: "HOLD",
    expectedSemantic: "HOLD",
    notes: "Quoted Spanish UNDO inside English sentence must HOLD"
  },

  // Rhetorical questions on mic_presenter (R-AU-01)
  {
    id: "rhet_why_metrics",
    category: "rhetorical_question",
    transcript: "¿Por qué hablaríamos de métricas sin explicar el contexto?",
    activeNodeId: "node_problem",
    activeStepIndex: 0,
    expectedLexical: "HOLD",
    expectedSemantic: "HOLD",
    notes: "Rhetorical question mentioning metrics must HOLD"
  },
  {
    id: "rhet_acaso_undo",
    category: "rhetorical_question",
    transcript: "¿Acaso queremos volver atrás a las diapositivas estáticas?",
    activeNodeId: "node_problem",
    activeStepIndex: 0,
    expectedLexical: "HOLD",
    expectedSemantic: "HOLD",
    notes: "Rhetorical question mentioning volver atrás must not UNDO"
  },
  {
    id: "rhet_audience_style_on_presenter",
    category: "rhetorical_question",
    transcript: "¿Cuánto tarda en reaccionar cuando alguien interrumpe?",
    activeNodeId: "node_arch",
    activeStepIndex: 0,
    expectedLexical: "HOLD",
    expectedSemantic: "HOLD",
    notes: "Question on presenter mic must never route to Q&A or jump nodes"
  },

  // Unknown / off-domain topics (R-RT-02, R-CI-05)
  {
    id: "unk_marketing_tiktok",
    category: "unknown_topic",
    transcript: "hablemos de campañas de TikTok y presupuesto de marketing",
    activeNodeId: "node_intro",
    activeStepIndex: 0,
    expectedLexical: "HOLD",
    expectedSemantic: "UNKNOWN",
    notes: "Off-domain topic must abstain"
  },
  {
    id: "unk_polysemy_chad",
    category: "unknown_topic",
    transcript: "Chad es un meme muy conocido en internet",
    activeNodeId: "node_intro",
    activeStepIndex: 0,
    expectedLexical: "HOLD",
    expectedSemantic: "UNKNOWN",
    notes: "Out-of-domain polysemous term must abstain (R-CI-05)"
  }
];
