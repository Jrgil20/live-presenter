import { render, screen, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ManifestStep } from "../contracts";
import { QaCardContent, StepContent } from "./content";

afterEach(cleanup);
const step = (component_type: ManifestStep["component_type"], payload: Record<string, unknown>): ManifestStep => ({
  step_id: "s",
  component_type,
  payload
});

describe("StepContent", () => {
  it("renders a heading with subtitle", () => {
    render(<StepContent step={step("heading", { title: "El problema", subtitle: "Sub" })} />);
    expect(screen.getByRole("heading", { name: "El problema" })).toBeTruthy();
    expect(screen.getByText("Sub")).toBeTruthy();
  });

  it("renders a metric card", () => {
    render(<StepContent step={step("metric_card", { label: "L", value: "500–700 ms", detail: "D" })} />);
    expect(screen.getByText("500–700 ms")).toBeTruthy();
    expect(screen.getByText("L")).toBeTruthy();
    expect(screen.getByText("D")).toBeTruthy();
  });

  it("keeps code line breaks and wraps instead of scrolling", () => {
    const { container } = render(<StepContent step={step("code_block", { language: "text", code: "a\nb" })} />);
    const pre = container.querySelector("pre") as HTMLElement;
    expect(pre.textContent).toBe("a\nb");
    expect(pre.style.whiteSpace).toBe("pre-wrap");
    expect(pre.style.overflowWrap).toBe("anywhere");
  });

  it("draws proportional bars, values with unit and the total", () => {
    const { container } = render(
      <StepContent
        step={step("micro_3d_chart", {
          title: "Presupuesto",
          unit: "ms",
          series: [{ label: "A", value: 150 }, { label: "B", value: 300 }, { label: "C", value: 0 }]
        })}
      />
    );
    const widths = [...container.querySelectorAll<HTMLElement>("[data-bar]")].map((b) => b.style.width);
    expect(widths).toEqual(["50%", "100%", "0%"]);
    expect(screen.getByText("150 ms")).toBeTruthy();
    expect(screen.getByText("Total: 450 ms")).toBeTruthy();
    expect(container.querySelector("canvas")).toBeNull();
  });

  it("clamps negative values and survives all-zero series", () => {
    const { container } = render(
      <StepContent step={step("micro_3d_chart", { title: "T", unit: "ms", series: [{ label: "A", value: -5 }, { label: "B", value: 0 }] })} />
    );
    const widths = [...container.querySelectorAll<HTMLElement>("[data-bar]")].map((b) => b.style.width);
    expect(widths).toEqual(["0%", "0%"]);
  });

  it("renders an image with alt from the caption and reserved size", () => {
    render(<StepContent step={step("image", { caption: "Saltar de tema", asset_url: "assets/x.png" })} />);
    const img = screen.getByAltText("Saltar de tema") as HTMLImageElement;
    expect(img.getAttribute("src")).toBe("/assets/x.png");
    expect(img.getAttribute("width")).toBe("1600");
    expect(img.getAttribute("height")).toBe("900");
  });

  it.each([
    ["heading", {}],
    ["metric_card", { label: 1 }],
    ["code_block", { code: 5 }],
    ["micro_3d_chart", { title: "t", unit: "ms", series: "x" }],
    ["micro_3d_chart", { title: "t", unit: "ms", series: [{ label: "a", value: "n" }] }],
    ["image", { caption: "c" }]
  ] as const)("shows a plain notice for a malformed %s", (type, payload) => {
    render(<StepContent step={step(type, payload)} />);
    expect(screen.getByText("Contenido no válido")).toBeTruthy();
  });
});

describe("QaCardContent", () => {
  it("shows title, fact, image alt from title, and source", () => {
    render(
      <QaCardContent
        card={{
          qa_id: "q",
          question_patterns: [],
          card_payload: { title: "Latencia", key_fact: "Hecho", visual_asset_url: "assets/qa/a.png", source: "Propuesta §7" }
        }}
      />
    );
    expect(screen.getByRole("heading", { name: "Latencia" })).toBeTruthy();
    expect(screen.getByText("Hecho")).toBeTruthy();
    expect(screen.getByAltText("Latencia").getAttribute("src")).toBe("/assets/qa/a.png");
    expect(screen.getByText(/Propuesta §7/)).toBeTruthy();
  });

  it("tolerates a card with only a title", () => {
    render(<QaCardContent card={{ qa_id: "q", question_patterns: [], card_payload: { title: "Solo" } }} />);
    expect(screen.getByText("Solo")).toBeTruthy();
  });
});
