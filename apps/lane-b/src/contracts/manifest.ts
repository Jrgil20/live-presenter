export type VoiceTriggerAction = "GOTO_NODE" | "REVEAL_STEP" | "UNDO_LAST_TRANSITION";

export interface VoiceTrigger {
  phrase: string;
  action: VoiceTriggerAction;
  target_id?: string;
}

export type ComponentType = "heading" | "metric_card" | "code_block" | "micro_3d_chart" | "image";

export interface ManifestStep {
  step_id: string;
  trigger_keywords?: string[];
  trigger_phrases?: string[];
  component_type: ComponentType;
  payload: Record<string, unknown>;
}

export interface ManifestNode {
  topic_id: string;
  title: string;
  semantic_anchors: string[];
  spatial: { x: number; y: number; z: number; tilt_deg: number };
  connected_to: string[];
  steps: ManifestStep[];
  trigger_phrases: string[];
}

export interface QaCard {
  qa_id: string;
  question_patterns: string[];
  card_payload: {
    title: string;
    key_fact?: string;
    visual_asset_url?: string;
    source?: string;
  };
}

export interface ManifestMeta {
  presentation_id: string;
  title: string;
  speaker: string;
  created_at: string;
  embedding_model: string;
  approved: boolean;
  approved_by: string;
  approved_at: string;
  domain_context: string;
  glossary_bias: string[];
  voice_triggers: VoiceTrigger[];
}

export interface Manifest {
  meta: ManifestMeta;
  nodes: ManifestNode[];
  qa_bank: QaCard[];
}
