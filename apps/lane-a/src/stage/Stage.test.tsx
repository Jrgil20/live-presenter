import { cleanup, render, screen } from "@testing-library/react";
import { motionValue, useReducedMotion } from "framer-motion";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Manifest } from "../contracts";
import type { ConfirmedView } from "../types";
import { Stage } from "./Stage";

vi.mock("framer-motion", async (orig) => ({ ...(await orig<typeof import("framer-motion")>()), useReducedMotion: vi.fn(() => false) }));
vi.mock("../inventory/content", () => ({
  StepContent: ({ step }: { step: { step_id: string } }) => <p>{step.step_id}</p>,
  QaCardContent: ({ card }: { card: { qa_id: string } }) => <p>{card.qa_id}</p>
}));

const step = (id: string) => ({ step_id: id, component_type: "heading", payload: {} });
const node = (id: string, x: number, to: string[]) => ({
  topic_id: id, title: `Title ${id}`, semantic_anchors: [], trigger_phrases: [], connected_to: to,
  spatial: { x, y: 0, z: 0, tilt_deg: 0 }, steps: [step(`${id}_0`), step(`${id}_1`), step(`${id}_2`)]
});
const manifest = {
  meta: {},
  nodes: [node("a", 0, ["b"]), node("b", 1, ["a"])],
  qa_bank: [{ qa_id: "qa1", question_patterns: [], card_payload: { title: "Card one" } }]
} as unknown as Manifest;
const view = (o: Partial<ConfirmedView> = {}): ConfirmedView =>
  ({ stateVersion: 1, nodeId: "a", stepIndex: 0, qaId: null, pinned: false, undoNodeId: null, ...o });
const pulse = motionValue(0);

afterEach(cleanup);
beforeEach(() => vi.mocked(useReducedMotion).mockReturnValue(false));

describe("Stage", () => {
  it("shows steps up to stepIndex and hides the rest from assistive technology", () => {
    render(<Stage manifest={manifest} view={view({ stepIndex: 1 })} pulse={pulse} />);
    expect(screen.getByText("a_0").closest("[aria-hidden]")).toBeNull();
    expect(screen.getByText("a_1").closest("[aria-hidden]")).toBeNull();
    expect(screen.getByText("a_2").closest("[aria-hidden=true]")).not.toBeNull();
  });

  it("keeps hidden steps mounted so layout never shifts", () => {
    const { rerender } = render(<Stage manifest={manifest} view={view()} pulse={pulse} />);
    const count = screen.getAllByText(/^a_/).length;
    rerender(<Stage manifest={manifest} view={view({ stepIndex: 2 })} pulse={pulse} />);
    expect(screen.getAllByText(/^a_/).length).toBe(count);
  });

  it("hides inactive panels and announces the active title once", () => {
    render(<Stage manifest={manifest} view={view()} pulse={pulse} />);
    expect(screen.getByText("b_0").closest("[aria-hidden=true]")).not.toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Title a");
  });

  it("draws one edge per undirected pair", () => {
    const { container } = render(<Stage manifest={manifest} view={view()} pulse={pulse} />);
    expect(container.querySelectorAll("svg line")).toHaveLength(1);
  });

  it("pre-mounts the card, shows it as a labelled section and leaves the node in place", () => {
    const { rerender } = render(<Stage manifest={manifest} view={view({ stepIndex: 1 })} pulse={pulse} />);
    expect(screen.queryByRole("region", { name: "Card one" })).toBeNull();
    expect(screen.getByText("qa1")).toBeTruthy();
    rerender(<Stage manifest={manifest} view={view({ stepIndex: 1, qaId: "qa1" })} pulse={pulse} />);
    expect(screen.getByRole("region", { name: "Card one" })).toBeTruthy();
    expect(screen.getByText("a_1").closest("[aria-hidden]")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("renders a pulse ring, and none under reduced motion", () => {
    const { container, unmount } = render(<Stage manifest={manifest} view={view()} pulse={pulse} />);
    expect(container.querySelector("[data-pulse]")).not.toBeNull();
    unmount();
    vi.mocked(useReducedMotion).mockReturnValue(true);
    const r = render(<Stage manifest={manifest} view={view()} pulse={pulse} />);
    expect(r.container.querySelector("[data-pulse]")).toBeNull();
  });

  it("shows no controls or status text", () => {
    render(<Stage manifest={manifest} view={view()} pulse={pulse} />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("never shows pending steps when returning to a topic", () => {
    const { rerender } = render(<Stage manifest={manifest} view={view({ stepIndex: 2 })} pulse={pulse} />);
    rerender(<Stage manifest={manifest} view={view({ nodeId: "b" })} pulse={pulse} />);
    rerender(<Stage manifest={manifest} view={view()} pulse={pulse} />);
    expect(screen.getByText("a_2").parentElement!.style.visibility).toBe("hidden");
  });
});
