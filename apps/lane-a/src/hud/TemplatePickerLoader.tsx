import { Component, lazy, Suspense, type ComponentProps, type ReactNode } from "react";

const TemplatePicker = lazy(() => import("./TemplatePicker"));

/** Without it, a failed download would unmount the whole HUD, keyboard included (R-AU-07). */
class PickerBoundary extends Component<{ children: ReactNode; close: () => void }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="templates-pending">
        <p role="alert">No se pudieron cargar las plantillas. El resto del panel sigue funcionando.</p>
        <button type="button" onClick={this.props.close}>Cerrar</button>
      </div>
    );
  }
}

/** Loads the picker on demand. Focus stays put meanwhile, so the dialog can give it back when it closes. */
export function TemplatePickerLoader(props: ComponentProps<typeof TemplatePicker>) {
  return (
    <PickerBoundary close={props.close}>
      <Suspense fallback={<div className="templates-pending" role="status"><p>Cargando plantillas…</p></div>}>
        <TemplatePicker {...props} />
      </Suspense>
    </PickerBoundary>
  );
}
