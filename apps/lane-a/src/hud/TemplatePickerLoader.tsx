import { Component, lazy, Suspense, useState, type ComponentProps, type ReactNode } from "react";

const download = () => lazy(() => import("./TemplatePicker"));

/** `lazy` remembers a failure for good, so a failed one is replaced. A successful one is kept for the next opening. */
let TemplatePicker = download();

interface BoundaryProps {
  children: ReactNode;
  retry: () => void;
  close: () => void;
}

/** Without it, a failed download would unmount the whole HUD, keyboard included (R-AU-07). */
class PickerBoundary extends Component<BoundaryProps, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch() {
    TemplatePicker = download();
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="templates-pending">
        <p role="alert">No se pudieron cargar las plantillas. El resto del panel sigue funcionando.</p>
        <div className="row">
          <button type="button" onClick={this.props.retry}>Reintentar</button>
          <button type="button" onClick={this.props.close}>Cerrar</button>
        </div>
      </div>
    );
  }
}

/** Loads the picker on demand. Focus stays put meanwhile, so the dialog can give it back when it closes. */
export function TemplatePickerLoader(props: ComponentProps<typeof TemplatePicker>) {
  const [attempt, setAttempt] = useState(0);
  const Picker = TemplatePicker;
  return (
    <PickerBoundary key={attempt} retry={() => setAttempt((n) => n + 1)} close={props.close}>
      <Suspense fallback={<div className="templates-pending" role="status"><p>Cargando plantillas…</p></div>}>
        <Picker {...props} />
      </Suspense>
    </PickerBoundary>
  );
}
