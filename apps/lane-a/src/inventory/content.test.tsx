import { render, screen, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ManifestStep } from "@live-presenter/contracts";
import { QaCardContent, readChart, StepContent } from "./content";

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

  it("keeps code line breaks", () => {
    const { container } = render(<StepContent step={step("code_block", { language: "text", code: "a\nb" })} />);
    expect(container.querySelector("pre")?.textContent).toBe("a\nb");
  });

  it("draws proportional bars and values with unit", () => {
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

describe("readChart", () => {
  it("returns typed values, with an empty unit when there is none", () => {
    expect(readChart({ title: "T", series: [{ label: "A", value: 1 }] })).toEqual({ title: "T", unit: "", series: [{ label: "A", value: 1 }] });
  });

  it("rejects anything it cannot draw honestly", () => {
    for (const series of [[], [{ label: "A", value: "1" }], [{ label: "", value: 1 }], [{ label: "A", value: NaN }], [null]])
      expect(readChart({ title: "T", series })).toBeNull();
    expect(readChart(undefined)).toBeNull();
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
