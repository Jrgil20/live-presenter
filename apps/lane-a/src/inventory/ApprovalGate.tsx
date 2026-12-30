import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Manifest } from "@live-presenter/contracts";
import { checkInventory, loadApproval, saveApproval } from "./approval";
import { InventoryList } from "./InventoryList";
import "./approval.css";

type State =
  | { kind: "checking" }
  | { kind: "missing"; assets: string[] }
  | { kind: "review"; fingerprint: string; stale: boolean }
  | { kind: "approved" };

const NAME_REQUIRED = "Escribe tu nombre para aprobar.";
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function describeInventory({ nodes, qa_bank }: Manifest): string {
  const steps = nodes.reduce((total, node) => total + node.steps.length, 0);
  return `${count(nodes.length, "tema", "temas")}, ${count(steps, "paso", "pasos")} y ${count(qa_bank.length, "tarjeta", "tarjetas")}`;
}

/** Renders children only when the stored approval matches the current inventory; otherwise the review screen. */
export function ApprovalGate({ manifest, children }: { manifest: Manifest; children: ReactNode }) {
  const id = manifest.meta.presentation_id;
  const [state, setState] = useState<State>({ kind: "checking" });
  const [name, setName] = useState("");
  const [message, setMessage] = useState<{ text: string; alert: boolean } | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);

  const check = useCallback(async () => {
    setState({ kind: "checking" });
    const result = await checkInventory(manifest);
    if (!result.ok) return setState({ kind: "missing", assets: result.missingAssets });
    const stored = loadApproval(id);
    if (stored?.fingerprint === result.fingerprint) return setState({ kind: "approved" });
    setState({ kind: "review", fingerprint: result.fingerprint, stale: stored !== null });
  }, [manifest, id]);

  useEffect(() => {
    void check();
  }, [check]);

  async function approve(e: FormEvent) {
    e.preventDefault();
    if (state.kind !== "review") return;
    if (!name.trim()) {
      setMessage({ text: NAME_REQUIRED, alert: true });
      nameInput.current?.focus();
      return;
    }
    const now = await checkInventory(manifest);
    if (!now.ok) return setState({ kind: "missing", assets: now.missingAssets });
    if (now.fingerprint !== state.fingerprint) {
      setState({ ...state, fingerprint: now.fingerprint });
      setMessage({ text: "Los archivos cambiaron mientras revisabas. Revisa de nuevo y aprueba otra vez.", alert: true });
      nameInput.current?.focus();
      return;
    }
    try {
      saveApproval({ presentationId: id, approvedBy: name.trim(), approvedAt: new Date().toISOString(), fingerprint: now.fingerprint });
    } catch {
      return setMessage({ text: "No se pudo guardar la aprobación. No se inició la presentación.", alert: true });
    }
    setState({ kind: "approved" });
  }

  if (state.kind === "approved") return <>{children}</>;
  if (state.kind === "checking") return <main className="approval"><p role="status">Comprobando recursos…</p></main>;
  if (state.kind === "missing") {
    return (
      <main className="approval">
        <h1>Faltan recursos</h1>
        <p>No se puede aprobar hasta que estos archivos existan y sean imágenes:</p>
        <ul>{state.assets.map((a) => <li key={a}><code>{a}</code></li>)}</ul>
        <button type="button" onClick={() => void check()}>Reintentar</button>
      </main>
    );
  }
  return (
    <main className="approval">
      <h1>{manifest.meta.title}</h1>
      <p className="approval-summary">
        Revisa todo antes de aprobar: {describeInventory(manifest)}. Es lo único que podrá verse en el escenario.
      </p>
      {state.stale && <p className="approval-note">El contenido cambió desde la última aprobación. Hay que revisarlo y aprobarlo de nuevo.</p>}
      <form aria-label="Revisión del contenido" onSubmit={(e) => void approve(e)} noValidate>
        <InventoryList manifest={manifest} />
        {/* Sticky, so the reviewer always sees what is left to do. */}
        <footer className="approval-actions">
          <div>
            <label htmlFor="approver">Nombre de quien aprueba</label>
            <input
              id="approver"
              name="approver"
              ref={nameInput}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (message?.text === NAME_REQUIRED) setMessage(null);
              }}
              autoComplete="name"
              aria-invalid={message?.alert && name.trim() === "" ? true : undefined}
              aria-describedby={message ? "approver-error" : "approver-hint"}
              required
            />
          </div>
          <button type="submit">Aprobar y empezar</button>
          {message ? (
            <p id="approver-error" className="approval-error" role={message.alert ? "alert" : undefined}>
              {message.text}
            </p>
          ) : (
            <p id="approver-hint" className="approval-hint">Obligatorio. Al aprobar se abre el panel.</p>
          )}
        </footer>
      </form>
    </main>
  );
}
