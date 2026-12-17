export type ListeningEvent = {
  type: "LISTENING";
  rms_level: number;
};

export type TranscriptUpdateEvent = {
  type: "TRANSCRIPT_UPDATE";
  segment_id: string;
  text: string;
  is_final: boolean;
  language: string;
  active_phrases?: string[];
};

export type AnticipatingEvent =
  | {
      type: "ANTICIPATING";
      candidate_node_id: string;
      confidence: number;
    }
  | {
      type: "ANTICIPATING";
      candidate_action: "REVEAL_STEP";
      candidate_node_id: string;
      step_index: number;
      confidence: number;
    }
  | {
      type: "ANTICIPATING";
      candidate_action: "SHOW_QA_CARD";
      candidate_qa_id: string;
      confidence: number;
    };

export type StateTransitionEvent =
  | { type: "GOTO_NODE"; target_id: string; transition_ms: number }
  | { type: "REVEAL_STEP"; target_id: string; step_index: number; transition_ms: number }
  | { type: "SHOW_QA_CARD"; target_id: string; transition_ms: number };

export type ManualOverrideEvent =
  | { type: "PIN_NODE"; target_id: string }
  | { type: "FORCE_GOTO"; target_id: string }
  | { type: "DISMISS_QA"; target_id?: string }
  | { type: "UNDO_LAST_TRANSITION"; target_id?: string };

export type ActiveStateSyncEvent = {
  type: "ACTIVE_STATE_SYNC";
  state_version: number;
  active_node_id: string;
  active_step_index: number;
  active_qa_id?: string;
  pinned: boolean;
  undo_node_id?: string;
};

export type WsEvent =
  | ListeningEvent
  | TranscriptUpdateEvent
  | AnticipatingEvent
  | StateTransitionEvent
  | ManualOverrideEvent
  | ActiveStateSyncEvent;
