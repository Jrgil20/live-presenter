import "./stage.css";

/** Shown before the first confirmed view. Neutral on purpose: it may already be on the projector. */
export function StageWaiting() {
  return (
    <div className="stage-waiting" role="status">
      <p>Escenario listo</p>
      <p>Esperando al panel del ponente…</p>
    </div>
  );
}
