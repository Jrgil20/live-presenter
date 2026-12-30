import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Home } from "./Home";

afterEach(cleanup);

describe("Home", () => {
  it("links to both windows in new tabs and says so", () => {
    render(<Home />);
    const nav = screen.getByRole("navigation", { name: "Ventanas" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/hud/", "/stage/"]);
    for (const link of links) {
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.textContent).toContain("Se abre en otra pestaña");
    }
  });

  it("gives the three steps in order, ending with the focus back on the panel", () => {
    render(<Home />);
    const steps = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(steps).toHaveLength(3);
    expect(steps[0]).toContain("Abre el panel");
    expect(steps[1]).toContain("Aprobar y empezar");
    expect(steps[2]).toContain("haz clic en el panel");
  });

  it("lists every keyboard control", () => {
    render(<Home />);
    const keys = [...screen.getByRole("table", { name: "Atajos del panel" }).querySelectorAll("kbd")].map((k) => k.textContent);
    expect(keys).toEqual(["1 a 4", "Q y luego 1 a 3", "→", "Enter", "PageDown", "Esc", "Z", "Backspace", "P"]);
  });
});
