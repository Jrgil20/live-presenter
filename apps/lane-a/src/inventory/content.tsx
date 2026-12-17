import type { CSSProperties, ReactNode } from "react";
import type { ManifestStep, QaCard } from "../contracts";
import { assetUrl } from "../manifest";

type Payload = Record<string, unknown>;

const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const optStr = (v: unknown): string | undefined => (typeof v === "string" && v !== "" ? v : undefined);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

const box: CSSProperties = { margin: 0, fontSize: "1em", lineHeight: 1.4 };
const panel: CSSProperties = {
  ...box,
  background: "var(--stage-surface)",
  border: "0.06em solid var(--stage-line)",
  borderRadius: "0.25em",
  padding: "0.8em 1em"
};
const muted: CSSProperties = { color: "var(--stage-muted)" };

function Invalid() {
  return <p style={{ ...panel, ...muted }}>Contenido no válido</p>;
}

function Img({ src, alt }: { src: string; alt: string }) {
  return (
    <img
      src={assetUrl(src)}
      alt={alt}
      width={1600}
      height={900}
      style={{ display: "block", width: "auto", maxWidth: "100%", height: "auto", maxHeight: "var(--image-max-height, none)", aspectRatio: "16 / 9", border: "0.06em solid var(--stage-line)" }}
    />
  );
}

function Heading({ p }: { p: Payload }) {
  const title = str(p.title);
  if (!title) return <Invalid />;
  const subtitle = optStr(p.subtitle);
  return (
    <div style={box}>
      <h2 style={{ margin: 0, fontSize: "2em", lineHeight: 1.15 }}>{title}</h2>
      {subtitle && <p style={{ ...muted, margin: "0.4em 0 0", fontSize: "1.1em" }}>{subtitle}</p>}
    </div>
  );
}

function Metric({ p }: { p: Payload }) {
  const label = str(p.label);
  const value = str(p.value);
  if (!label || !value) return <Invalid />;
  const detail = optStr(p.detail);
  return (
    <div style={panel}>
      <p style={{ ...muted, margin: 0 }}>{label}</p>
      <p style={{ margin: "0.2em 0", fontSize: "2em", fontWeight: 700, color: "var(--stage-accent)", lineHeight: 1.1 }}>{value}</p>
      {detail && <p style={{ margin: 0 }}>{detail}</p>}
    </div>
  );
}

function Code({ p }: { p: Payload }) {
  const code = str(p.code);
  if (!code) return <Invalid />;
  return (
    <pre
      style={{
        ...panel,
        fontFamily: "var(--mono)",
        fontSize: "0.85em",
        whiteSpace: "pre-wrap",
        overflowWrap: "anywhere"
      }}
    >
      {code}
    </pre>
  );
}

function Chart({ p }: { p: Payload }) {
  const title = str(p.title);
  const unit = optStr(p.unit) ?? "";
  if (!title || !Array.isArray(p.series) || p.series.length === 0) return <Invalid />;
  const rows: { label: string; value: number }[] = [];
  for (const raw of p.series as unknown[]) {
    const r = (raw ?? {}) as Payload;
    const label = str(r.label);
    const value = num(r.value);
    if (!label || value === null) return <Invalid />;
    rows.push({ label, value });
  }
  const max = Math.max(0, ...rows.map((r) => r.value));
  const total = rows.reduce((sum, r) => sum + r.value, 0);
  const withUnit = (n: number) => (unit ? `${n} ${unit}` : `${n}`);
  return (
    <figure style={panel}>
      <figcaption style={{ fontWeight: 700, marginBottom: "0.6em" }}>{title}</figcaption>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: "0.6em" }}>
        {rows.map((r) => (
          <li key={r.label}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: "1em" }}>
              <span>{r.label}</span>
              <span style={{ fontWeight: 700 }}>{withUnit(r.value)}</span>
            </div>
            <div aria-hidden style={{ background: "var(--stage-bg)", height: "0.9em", marginTop: "0.2em" }}>
              <div
                data-bar
                style={{
                  width: `${max > 0 ? (Math.max(0, r.value) / max) * 100 : 0}%`,
                  height: "100%",
                  background: "var(--stage-accent)",
                  boxShadow: "0.15em 0.15em 0 var(--stage-ink)"
                }}
              />
            </div>
          </li>
        ))}
      </ul>
      <p style={{ ...muted, margin: "0.8em 0 0" }}>{`Total: ${withUnit(total)}`}</p>
    </figure>
  );
}

function ImageStep({ p }: { p: Payload }) {
  const caption = str(p.caption);
  const url = str(p.asset_url);
  if (!caption || !url) return <Invalid />;
  return (
    <figure style={box}>
      <Img src={url} alt={caption} />
      <figcaption style={{ ...muted, marginTop: "0.5em" }}>{caption}</figcaption>
    </figure>
  );
}

function renderStep(step: ManifestStep): ReactNode {
  const p = step.payload ?? {};
  switch (step.component_type) {
    case "heading": return <Heading p={p} />;
    case "metric_card": return <Metric p={p} />;
    case "code_block": return <Code p={p} />;
    case "micro_3d_chart": return <Chart p={p} />;
    case "image": return <ImageStep p={p} />;
    default: return <Invalid />;
  }
}

/** Pre-approved content, rendered as is. Inherits colour from its container. No entrance animation: the stage owns motion. */
export function StepContent({ step }: { step: ManifestStep }) {
  return <>{renderStep(step)}</>;
}

export function QaCardContent({ card }: { card: QaCard }) {
  const c = card.card_payload ?? {};
  const title = str(c.title);
  if (!title) return <Invalid />;
  const fact = optStr(c.key_fact);
  const img = optStr(c.visual_asset_url);
  const source = optStr(c.source);
  return (
    <article style={{ ...box, display: "flex", flexWrap: "wrap", alignItems: "center", gap: "1.5em" }}>
      <div style={{ flex: "1 1 12em", display: "grid", gap: "0.8em" }}>
        <h2 style={{ margin: 0, fontSize: "1.6em", lineHeight: 1.15 }}>{title}</h2>
        {fact && <p style={{ margin: 0 }}>{fact}</p>}
        {source && <p style={{ ...muted, margin: 0 }}>{`Fuente: ${source}`}</p>}
      </div>
      {img && <div style={{ flex: "2 1 22em" }}><Img src={img} alt={title} /></div>}
    </article>
  );
}
