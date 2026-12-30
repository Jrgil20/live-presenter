import { useEffect, useRef } from "react";
import type { Manifest } from "@live-presenter/contracts";
import { loadApproval } from "./approval";
import { InventoryList } from "./InventoryList";
import "./approval.css";

/** Read-only look at the approved content during the talk. It reads the approval record and never writes it. */
export function ContentReview({ manifest, close }: { manifest: Manifest; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => ref.current?.showModal(), []);
  const approval = loadApproval(manifest.meta.presentation_id);
  const date = approval ? new Date(approval.approvedAt) : null;
  return (
    <dialog
      ref={ref}
      className="approval content-review"
      aria-labelledby="h-review"
      onClose={close}
      onClick={(e) => e.target === ref.current && ref.current.close()}
      // The talk listens on window: keys here must not move it.
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header>
        <div>
          <h2 id="h-review">Contenido aprobado</h2>
          <p className="approval-summary">
            {approval && `Aprobado por ${approval.approvedBy}`}
            {date && !Number.isNaN(date.getTime()) && ` el ${date.toLocaleString("es", { dateStyle: "long", timeStyle: "short" })}`}
            {approval && ". "}
            Solo lectura: nada de esto cambia el escenario ni la aprobación.
          </p>
        </div>
        <button type="button" onClick={() => ref.current?.close()}>Cerrar</button>
      </header>
      <InventoryList manifest={manifest} />
    </dialog>
  );
}
