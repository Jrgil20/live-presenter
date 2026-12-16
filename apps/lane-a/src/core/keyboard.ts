export type KeyCommand =
  | { type: "goto_index"; index: number }
  | { type: "qa_index"; index: number }
  | { type: "undo" }
  | { type: "accept" }
  | { type: "next" }
  | { type: "escape" }
  | { type: "toggle_pin" };

const QA_WINDOW_MS = 1_500;

const isEditable = (el: Element): boolean =>
  el.matches("input, textarea, select") || (el as HTMLElement).isContentEditable === true;

/** Stateful because of the `Q` prefix. Returns null when the key is not ours. Indexes are zero-based. */
export function createKeyMapper(): (event: KeyboardEvent, now: number) => KeyCommand | null {
  let qAt: number | null = null;

  return (event, now) => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return null;
    const target = event.target instanceof Element ? event.target : null;
    if (target && isEditable(target)) return null;

    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const pending = qAt !== null && now - qAt <= QA_WINDOW_MS;
    qAt = null;

    if (key === "q") {
      qAt = now;
      return null;
    }
    if (pending && /^\d$/.test(key)) return key >= "1" && key <= "3" ? { type: "qa_index", index: Number(key) - 1 } : null;

    switch (key) {
      case "1": case "2": case "3": case "4":
        return { type: "goto_index", index: Number(key) - 1 };
      case "z": case "Backspace":
        return { type: "undo" };
      case "Enter":
        return target?.closest("button, a") ? null : { type: "accept" };
      case "PageDown":
        return { type: "accept" };
      case "ArrowRight":
        return { type: "next" };
      case "Escape":
        return { type: "escape" };
      case "p":
        return { type: "toggle_pin" };
      default:
        return null;
    }
  };
}
