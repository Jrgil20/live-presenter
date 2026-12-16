import type { WsEvent } from "../contracts";
import type { TranscriptSegment } from "../types";

/** Validates one WebSocket frame against contract 0.2.0. Null when malformed. */
export function parseFrame(_data: unknown): WsEvent | null {
  throw new Error("not implemented");
}

export type InboundEffect =
  | { type: "pulse"; level: number }
  | { type: "transcript"; segment: TranscriptSegment }
  | { type: "propose"; nodeId: string; confidence: number }
  | { type: "undo" }
  | { type: "ignored"; eventType: WsEvent["type"] };

export function interpret(_event: WsEvent): InboundEffect {
  throw new Error("not implemented");
}

/** Replaces by segment id, ignores partials after a final, keeps the newest 50. */
export function mergeSegment(_segments: TranscriptSegment[], _next: TranscriptSegment): TranscriptSegment[] {
  throw new Error("not implemented");
}
