export type KeyCommand =
  | { type: "goto_index"; index: number }
  | { type: "qa_index"; index: number }
  | { type: "undo" }
  | { type: "accept" }
  | { type: "next" }
  | { type: "escape" }
  | { type: "toggle_pin" };

/** Stateful because of the `Q` prefix. Returns null when the key is not ours. Indexes are zero-based. */
export function createKeyMapper(): (event: KeyboardEvent, now: number) => KeyCommand | null {
  throw new Error("not implemented");
}
