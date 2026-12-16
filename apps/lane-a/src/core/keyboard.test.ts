import { describe, expect, it } from "vitest";
import { createKeyMapper } from "./keyboard";

const key = (k: string, init: KeyboardEventInit = {}, target?: EventTarget) => {
  const e = new KeyboardEvent("keydown", { key: k, bubbles: true, ...init });
  if (target) Object.defineProperty(e, "target", { value: target });
  return e;
};

describe("createKeyMapper", () => {
  it("maps the controls table", () => {
    const m = createKeyMapper();
    expect(m(key("1"), 0)).toEqual({ type: "goto_index", index: 0 });
    expect(m(key("4"), 0)).toEqual({ type: "goto_index", index: 3 });
    expect(m(key("z"), 0)).toEqual({ type: "undo" });
    expect(m(key("Z"), 0)).toEqual({ type: "undo" });
    expect(m(key("Backspace"), 0)).toEqual({ type: "undo" });
    expect(m(key("Enter"), 0)).toEqual({ type: "accept" });
    expect(m(key("PageDown"), 0)).toEqual({ type: "accept" });
    expect(m(key("ArrowRight"), 0)).toEqual({ type: "next" });
    expect(m(key("Escape"), 0)).toEqual({ type: "escape" });
    expect(m(key("p"), 0)).toEqual({ type: "toggle_pin" });
    expect(m(key("P"), 0)).toEqual({ type: "toggle_pin" });
  });
  it("ignores keys that are not ours, including 0 and 5", () => {
    const m = createKeyMapper();
    for (const k of ["0", "5", "a", " ", "ArrowLeft", "Tab"]) expect(m(key(k), 0)).toBeNull();
  });
  it("Q then 1 to 3 within 1.5 s shows a card", () => {
    const m = createKeyMapper();
    expect(m(key("q"), 1000)).toBeNull();
    expect(m(key("2"), 2500)).toEqual({ type: "qa_index", index: 1 });
    // The prefix is consumed.
    expect(m(key("2"), 2600)).toEqual({ type: "goto_index", index: 1 });
  });
  it("Q window expires after 1.5 s", () => {
    const m = createKeyMapper();
    m(key("Q"), 1000);
    expect(m(key("1"), 2501)).toEqual({ type: "goto_index", index: 0 });
  });
  it("Q then 4 is not a card and does not jump", () => {
    const m = createKeyMapper();
    m(key("q"), 0);
    expect(m(key("4"), 100)).toBeNull();
    expect(m(key("1"), 200)).toEqual({ type: "goto_index", index: 0 });
  });
  it("Q then a non-digit cancels the prefix and handles the key normally", () => {
    const m = createKeyMapper();
    m(key("q"), 0);
    expect(m(key("z"), 100)).toEqual({ type: "undo" });
    expect(m(key("1"), 200)).toEqual({ type: "goto_index", index: 0 });
  });
  it("Q twice restarts the window", () => {
    const m = createKeyMapper();
    m(key("q"), 0);
    m(key("q"), 1400);
    expect(m(key("3"), 2800)).toEqual({ type: "qa_index", index: 2 });
  });
  it("ignores modifiers and auto-repeat", () => {
    const m = createKeyMapper();
    for (const init of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { repeat: true }]) {
      expect(m(key("1", init), 0)).toBeNull();
      expect(m(key("z", init), 0)).toBeNull();
    }
    m(key("q"), 0);
    expect(m(key("1", { repeat: true }), 10)).toBeNull();
    expect(m(key("1"), 20)).toEqual({ type: "qa_index", index: 0 });
  });
  it("ignores editable targets", () => {
    const m = createKeyMapper();
    const input = document.createElement("input");
    const area = document.createElement("textarea");
    const select = document.createElement("select");
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    Object.defineProperty(editable, "isContentEditable", { value: true });
    const inner = document.createElement("span");
    editable.append(inner);
    Object.defineProperty(inner, "isContentEditable", { value: true });
    for (const t of [input, area, select, editable, inner]) {
      expect(m(key("1", {}, t), 0)).toBeNull();
      expect(m(key("Backspace", {}, t), 0)).toBeNull();
    }
    expect(m(key("1", {}, document.createElement("div")), 0)).toEqual({ type: "goto_index", index: 0 });
  });
  it("Enter on a focused button or link keeps its native behaviour", () => {
    const m = createKeyMapper();
    const button = document.createElement("button");
    const link = document.createElement("a");
    link.href = "#x";
    const inside = document.createElement("span");
    button.append(inside);
    expect(m(key("Enter", {}, button), 0)).toBeNull();
    expect(m(key("Enter", {}, link), 0)).toBeNull();
    expect(m(key("Enter", {}, inside), 0)).toBeNull();
    expect(m(key("PageDown", {}, button), 0)).toEqual({ type: "accept" });
    expect(m(key("1", {}, button), 0)).toEqual({ type: "goto_index", index: 0 });
  });
});
