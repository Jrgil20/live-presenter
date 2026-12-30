import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openStageChannel } from "../core/window-sync";
import { manifest } from "../manifest";
import type { ConfirmedView } from "../types";
import { StageWindow } from "./StageWindow";

const close = vi.fn();
vi.mock("../core/window-sync", () => ({ openStageChannel: vi.fn(() => close) }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const handlers = () => vi.mocked(openStageChannel).mock.lastCall![1];
const view: ConfirmedView = {
  stateVersion: 1, nodeId: manifest.nodes[0]!.topic_id, stepIndex: 0, qaId: null, pinned: false, undoNodeId: null
};

describe("StageWindow", () => {
  it("says it is waiting, without controls, until the first view", () => {
    render(<StageWindow />);
    expect(screen.getByRole("status").textContent).toContain("Esperando al panel del ponente");
    expect(document.querySelectorAll("button, a, input, [tabindex]")).toHaveLength(0);
  });

  it("keeps waiting when only a template or a pulse arrives", () => {
    render(<StageWindow />);
    act(() => {
      handlers().onTemplate("lima");
      handlers().onPulse(0.5);
    });
    expect(screen.getByText(/Esperando al panel/)).toBeTruthy();
    expect(document.querySelector("[data-template]")).toBeNull();
  });

  it("replaces the waiting text with the stage, in the template already chosen", () => {
    render(<StageWindow />);
    act(() => {
      handlers().onTemplate("lima");
      handlers().onView(view);
    });
    expect(screen.queryByText(/Esperando al panel/)).toBeNull();
    expect(document.querySelector("[data-template]")?.getAttribute("data-template")).toBe("lima");
    expect(screen.getByRole("region", { name: manifest.nodes[0]!.title })).toBeTruthy();
  });

  it("closes the channel on unmount", () => {
    render(<StageWindow />).unmount();
    expect(close).toHaveBeenCalledOnce();
  });
});
