import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { manifest } from "../manifest";
import { loadApproval, saveApproval } from "./approval";
import { ContentReview } from "./ContentReview";

const id = manifest.meta.presentation_id;
const record = { presentationId: id, approvedBy: "Jean", approvedAt: "2026-12-29T15:00:00.000Z", fingerprint: "abc" };

// jsdom has no modal dialogs.
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.dispatchEvent(new Event("close")); };
  localStorage.clear();
  saveApproval(record);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ContentReview", () => {
  it("shows every topic and card, and who approved them", () => {
    render(<ContentReview manifest={manifest} close={vi.fn()} />);
    const dialog = screen.getByRole("dialog", { name: "Contenido aprobado" });
    expect(dialog.textContent).toMatch(/Aprobado por Jean el 29 de diciembre de 2026/);
    for (const node of manifest.nodes) expect(within(dialog).getByRole("region", { name: node.title })).toBeTruthy();
    for (const card of manifest.qa_bank) expect(within(dialog).getByText(card.card_payload.title)).toBeTruthy();
    expect(within(dialog).queryByRole("textbox")).toBeNull();
    expect(within(dialog).getAllByRole("button")).toHaveLength(1);
  });

  it("never touches the approval record", () => {
    const write = vi.spyOn(Storage.prototype, "setItem");
    const remove = vi.spyOn(Storage.prototype, "removeItem");
    const close = vi.fn();
    render(<ContentReview manifest={manifest} close={close} />);
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }));
    expect(close).toHaveBeenCalledOnce();
    expect(write).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(loadApproval(id)).toEqual(record);
  });

  it("keeps its keys away from the talk controls", () => {
    render(<ContentReview manifest={manifest} close={vi.fn()} />);
    const heard = vi.fn();
    window.addEventListener("keydown", heard);
    fireEvent.keyDown(screen.getByRole("button", { name: "Cerrar" }), { key: "ArrowRight" });
    window.removeEventListener("keydown", heard);
    expect(heard).not.toHaveBeenCalled();
  });
});
