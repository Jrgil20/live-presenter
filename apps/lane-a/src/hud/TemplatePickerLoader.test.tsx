import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// `lazy` remembers its result, so each test loads its own copy of the module.
beforeEach(() => vi.resetModules());
afterEach(() => {
  cleanup();
  vi.doUnmock("./TemplatePicker");
  vi.restoreAllMocks();
});

async function setup(load: () => Promise<{ default: () => React.JSX.Element }>) {
  vi.doMock("./TemplatePicker", load);
  const { TemplatePickerLoader } = await import("./TemplatePickerLoader");
  const close = vi.fn();
  render(<TemplatePickerLoader current={null} choose={vi.fn()} close={close} />);
  return close;
}

describe("TemplatePickerLoader", () => {
  it("says it is loading without taking focus, then shows the picker", async () => {
    let finish = () => {};
    const downloaded = new Promise<void>((resolve) => { finish = resolve; });
    await setup(async () => {
      await downloaded;
      return { default: () => <p>LISTA</p> };
    });
    expect(screen.getByRole("status").textContent).toBe("Cargando plantillas…");
    expect(document.activeElement).toBe(document.body);
    finish();
    expect(await screen.findByText("LISTA")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("reports a failed download and can be closed", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const close = await setup(() => Promise.reject(new Error("offline")));
    expect((await screen.findByRole("alert")).textContent).toContain("No se pudieron cargar las plantillas");
    fireEvent.click(screen.getByRole("button", { name: "Cerrar" }));
    expect(close).toHaveBeenCalledOnce();
  });

  it("retries a failed download from the message, or by opening the list again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let online = false;
    vi.doMock("./TemplatePicker", () => {
      if (!online) throw new Error("offline");
      return { default: () => <p>LISTA</p> };
    });
    const { TemplatePickerLoader } = await import("./TemplatePickerLoader");
    const ui = <TemplatePickerLoader current={null} choose={vi.fn()} close={vi.fn()} />;
    const { unmount } = render(ui);
    fireEvent.click(await screen.findByRole("button", { name: "Reintentar" }));
    expect(screen.getByRole("status").textContent).toBe("Cargando plantillas…");
    expect(await screen.findByRole("alert")).toBeTruthy();
    unmount();
    online = true;
    render(ui);
    expect(await screen.findByText("LISTA")).toBeTruthy();
  });
});
