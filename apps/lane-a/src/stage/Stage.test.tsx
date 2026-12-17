import { cleanup, render, screen } from "@testing-library/react";
import { motionValue, useReducedMotion } from "framer-motion";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Manifest } from "@live-presenter/contracts";
import type { ConfirmedView } from "../types";
import { templates } from "../templates";
import { Stage } from "./Stage";

vi.mock("framer-motion", async (orig) => ({ ...(await orig<typeof import("framer-motion")>()), useReducedMotion: vi.fn(() => false) }));
vi.mock("../inventory/content", async (orig) => ({
  ...(await orig<typeof import("../inventory/content")>()),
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
const template = templates[0]!;

afterEach(cleanup);
beforeEach(() => vi.mocked(useReducedMotion).mockReturnValue(false));

describe("Stage", () => {
  it("shows steps up to stepIndex and hides the rest from assistive technology", () => {
    render(<Stage manifest={manifest} view={view({ stepIndex: 1 })} pulse={pulse} template={template} />);
    expect(screen.getByText("a_0").closest("[aria-hidden]")).toBeNull();
    expect(screen.getByText("a_1").closest("[aria-hidden]")).toBeNull();
    expect(screen.getByText("a_2").closest("[aria-hidden=true]")).not.toBeNull();
  });

  it("keeps hidden steps mounted so layout never shifts", () => {
    const { rerender } = render(<Stage manifest={manifest} view={view()} pulse={pulse} template={template} />);
    const count = screen.getAllByText(/^a_/).length;
    rerender(<Stage manifest={manifest} view={view({ stepIndex: 2 })} pulse={pulse} template={template} />);
    expect(screen.getAllByText(/^a_/).length).toBe(count);
  });

  it("hides inactive panels and announces the active title once", () => {
    render(<Stage manifest={manifest} view={view()} pulse={pulse} template={template} />);
    expect(screen.getByText("b_0").closest("[aria-hidden=true]")).not.toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Title a");
  });

  it("pre-mounts the card, shows it as a labelled section and leaves the node in place", () => {
    const { rerender } = render(<Stage manifest={manifest} view={view({ stepIndex: 1 })} pulse={pulse} template={template} />);
    expect(screen.queryByRole("region", { name: "Card one" })).toBeNull();
    expect(screen.getByText("qa1")).toBeTruthy();
    rerender(<Stage manifest={manifest} view={view({ stepIndex: 1, qaId: "qa1" })} pulse={pulse} template={template} />);
    expect(screen.getByRole("region", { name: "Card one" })).toBeTruthy();
    expect(screen.getByText("a_1").closest("[aria-hidden]")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("renders a pulse ring, and none under reduced motion", () => {
    const { container, unmount } = render(<Stage manifest={manifest} view={view()} pulse={pulse} template={template} />);
    expect(container.querySelector("[data-pulse]")).not.toBeNull();
    unmount();
    vi.mocked(useReducedMotion).mockReturnValue(true);
    const r = render(<Stage manifest={manifest} view={view()} pulse={pulse} template={template} />);
    expect(r.container.querySelector("[data-pulse]")).toBeNull();
  });

  it("shows no controls or status text", () => {
    render(<Stage manifest={manifest} view={view()} pulse={pulse} template={template} />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("never shows pending steps when returning to a topic", () => {
    const { rerender } = render(<Stage manifest={manifest} view={view({ stepIndex: 2 })} pulse={pulse} template={template} />);
    rerender(<Stage manifest={manifest} view={view({ nodeId: "b" })} pulse={pulse} template={template} />);
    rerender(<Stage manifest={manifest} view={view()} pulse={pulse} template={template} />);
    expect(screen.getByText("a_2").closest<HTMLElement>(".step")!.style.visibility).toBe("hidden");
  });

  it("keeps topic, step and card when the template changes", () => {
    const props = { manifest, pulse, view: view({ stepIndex: 1, qaId: "qa1" }) };
    const { container, rerender } = render(<Stage {...props} template={template} />);
    rerender(<Stage {...props} template={templates[7]!} />);
    expect(container.querySelector("[data-template]")?.getAttribute("data-template")).toBe(templates[7]!.id);
    expect(screen.getByRole("region", { name: "Card one" })).toBeTruthy();
    expect(screen.getByText("a_1").closest("[aria-hidden]")).toBeNull();
    expect(screen.getByText("a_2").closest("[aria-hidden=true]")).not.toBeNull();
  });

  it("shows every step as flat HTML when WebGL is missing", () => {
    const { container } = render(<Stage manifest={manifest} view={view()} pulse={pulse} template={template} />);
    expect(container.querySelector(".stage-canvas.flat")).not.toBeNull();
    expect(container.querySelector("canvas")).toBeNull();
  });

  it("draws columns for a small chart and rows when columns cannot show it", () => {
    const chart = (values: number[]) =>
      ({
        ...manifest,
        nodes: [{ ...node("a", 0, []), steps: [step("h"), { step_id: "c", component_type: "micro_3d_chart", payload: { title: "T", unit: "ms", series: values.map((value, i) => ({ label: `L${i}`, value })) } }] }]
      }) as unknown as Manifest;
    const { container, rerender } = render(<Stage manifest={chart([10, 20])} view={view({ stepIndex: 1 })} pulse={pulse} template={template} />);
    expect(container.querySelectorAll(".column")).toHaveLength(2);
    for (const values of [[10, -5], [1, 2, 3, 4, 5]]) {
      rerender(<Stage manifest={chart(values)} view={view({ stepIndex: 1 })} pulse={pulse} template={template} />);
      expect(container.querySelectorAll(".column")).toHaveLength(0);
      expect(screen.getByText("c")).toBeTruthy();
    }
  });
});
