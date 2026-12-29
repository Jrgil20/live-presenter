import "./home.css";

/** Mirrors the table in `apps/lane-a/README.md`. Each entry of `keys` is an alternative. */
const SHORTCUTS: { keys: string[]; action: string }[] = [
  { keys: ["1 a 4"], action: "Ir a un tema" },
  { keys: ["Q y luego 1 a 3"], action: "Mostrar una tarjeta" },
  { keys: ["→"], action: "Siguiente paso, o cerrar la tarjeta" },
  { keys: ["Enter", "PageDown"], action: "Aceptar la sugerencia" },
  { keys: ["Esc"], action: "Cancelar la sugerencia, o cerrar la tarjeta" },
  { keys: ["Z", "Backspace"], action: "Deshacer" },
  { keys: ["P"], action: "Fijar el tema" }
];

function WindowLink({ href, name, detail }: { href: string; name: string; detail: string }) {
  return (
    // A new tab keeps these steps at hand and never replaces a running talk.
    <a href={href} target="_blank" rel="noopener">
      <strong>{name}</strong>
      <span>{detail} Se abre en otra pestaña.</span>
    </a>
  );
}

/** Entry page. Only links and instructions: it never opens the window channel. */
export function Home() {
  return (
    <main className="home">
      <h1>Live Presenter</h1>
      <p>Dos ventanas: tú manejas el panel y el público ve el escenario.</p>

      <nav aria-label="Ventanas">
        <WindowLink href="/hud/" name="Panel del ponente" detail="Privado: apruebas el contenido y manejas la charla." />
        <WindowLink href="/stage/" name="Escenario" detail="Público: lo que se proyecta." />
      </nav>

      <section aria-labelledby="h-start">
        <h2 id="h-start">Cómo empezar</h2>
        <ol>
          <li>Abre el panel del ponente en tu portátil.</li>
          <li>Revisa el contenido, escribe tu nombre y pulsa «Aprobar y empezar».</li>
          <li>
            Abre el escenario en una segunda ventana del mismo navegador y muévela al proyector. Después haz clic en el panel: es la
            ventana que escucha el teclado.
          </li>
        </ol>
      </section>

      <section aria-labelledby="h-keys">
        <h2 id="h-keys">Atajos del panel</h2>
        <table aria-labelledby="h-keys">
          <thead>
            <tr>
              <th scope="col">Tecla</th>
              <th scope="col">Acción</th>
            </tr>
          </thead>
          <tbody>
            {SHORTCUTS.map(({ keys, action }) => (
              <tr key={action}>
                <td>
                  {keys.map((key, i) => (
                    <span key={key}>
                      {i > 0 && " o "}
                      <kbd>{key}</kbd>
                    </span>
                  ))}
                </td>
                <td>{action}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}
