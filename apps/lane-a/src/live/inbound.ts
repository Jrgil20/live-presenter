import type { WsEvent } from "@live-presenter/contracts";
import type { ProposableIntent, TranscriptSegment } from "../types";

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const num = (v: unknown, min: number, max = Infinity): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const int = (v: unknown): v is number => num(v, 0) && Number.isInteger(v);

type Check = (v: unknown) => boolean;

/** Required keys must pass, optional keys pass when present, unknown keys fail. */
function shape(o: Obj, required: Record<string, Check>, optional: Record<string, Check> = {}): boolean {
  const own = (obj: object, key: string) => Object.hasOwn(obj, key);
  return (
    Object.keys(o).every((k) => k === "type" || own(required, k) || own(optional, k)) &&
    Object.entries(required).every(([k, f]) => own(o, k) && f(o[k])) &&
    Object.entries(optional).every(([k, f]) => !own(o, k) || f(o[k]))
  );
}

const text: Check = (v) => typeof v === "string";
const bool: Check = (v) => typeof v === "boolean";
const ms: Check = (v) => num(v, 0);
const unit: Check = (v) => num(v, 0, 1);

function validate(o: Obj): boolean {
  switch (o["type"]) {
    case "LISTENING":
      return shape(o, { rms_level: unit });
    case "ANTICIPATING": {
      if (Object.hasOwn(o, "candidate_action")) {
        const action = o["candidate_action"];
        if (action === "REVEAL_STEP") {
          return shape(o, {
            candidate_action: (v) => v === "REVEAL_STEP",
            candidate_node_id: str,
            step_index: int,
            confidence: unit
          });
        }
        if (action === "SHOW_QA_CARD") {
          return shape(o, {
            candidate_action: (v) => v === "SHOW_QA_CARD",
            candidate_qa_id: str,
            confidence: unit
          });
        }
        return false;
      }
      return shape(o, { candidate_node_id: str, confidence: unit });
    }
    case "GOTO_NODE":
    case "SHOW_QA_CARD":
      return shape(o, { target_id: str, transition_ms: ms });
    case "REVEAL_STEP":
      return shape(o, { target_id: str, step_index: int, transition_ms: ms });
    case "PIN_NODE":
    case "FORCE_GOTO":
      return shape(o, { target_id: str });
    case "DISMISS_QA":
    case "UNDO_LAST_TRANSITION":
      return shape(o, {}, { target_id: str });
    case "TRANSCRIPT_UPDATE":
      return shape(
        o,
        { segment_id: str, text, is_final: bool, language: (v) => typeof v === "string" && v.length >= 2 },
        { active_phrases: (v) => Array.isArray(v) && v.every(str) }
      );
    case "ACTIVE_STATE_SYNC":
      return shape(
        o,
        { state_version: int, active_node_id: str, active_step_index: int, pinned: bool },
        { active_qa_id: str, undo_node_id: str }
      );
    default:
      return false;
  }
}

/** Validates one WebSocket frame against contract 0.3.0. Null when malformed. */
export function parseFrame(data: unknown): WsEvent | null {
  if (typeof data !== "string") return null;
  try {
    const parsed: unknown = JSON.parse(data);
    // The checks above mirror WsEvent, so the cast only follows them.
    return isObj(parsed) && validate(parsed) ? (parsed as WsEvent) : null;
  } catch {
    return null;
  }
}

export type InboundEffect =
  | { type: "pulse"; level: number }
  | { type: "transcript"; segment: TranscriptSegment }
  | { type: "propose"; intent: ProposableIntent; confidence: number }
  | { type: "undo" }
  | { type: "ignored"; eventType: WsEvent["type"] };

export function interpret(event: WsEvent): InboundEffect {
  switch (event.type) {
    case "LISTENING":
      return { type: "pulse", level: event.rms_level };
    case "TRANSCRIPT_UPDATE":
      return {
        type: "transcript",
        segment: {
          segmentId: event.segment_id,
          text: event.text,
          isFinal: event.is_final,
          language: event.language,
          activePhrases: event.active_phrases ?? []
        }
      };
    case "ANTICIPATING":
      if ("candidate_action" in event) {
        return event.candidate_action === "REVEAL_STEP"
          ? {
              type: "propose",
              intent: { type: "reveal", nodeId: event.candidate_node_id, stepIndex: event.step_index },
              confidence: event.confidence
            }
          : {
              type: "propose",
              intent: { type: "show_qa", qaId: event.candidate_qa_id },
              confidence: event.confidence
            };
      }
      return {
        type: "propose",
        intent: { type: "goto", nodeId: event.candidate_node_id },
        confidence: event.confidence
      };
    case "UNDO_LAST_TRANSITION":
      return { type: "undo" };
    default:
      return { type: "ignored", eventType: event.type };
  }
}

const MAX_SEGMENTS = 50;

/** Replaces by segment id, ignores partials after a final, keeps the newest 50. */
export function mergeSegment(segments: TranscriptSegment[], next: TranscriptSegment): TranscriptSegment[] {
  const i = segments.findIndex((s) => s.segmentId === next.segmentId);
  if (i < 0) return [...segments, next].slice(-MAX_SEGMENTS);
  if (segments[i]?.isFinal && !next.isFinal) return segments;
  return segments.map((s, j) => (j === i ? next : s));
}
