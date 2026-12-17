import type { ManifestStep, QaCard } from "@live-presenter/contracts";
import { assetUrl } from "../manifest";
import "./content.css";

type Payload = Record<string, unknown>;

export interface ChartData {
  title: string;
  unit: string;
  series: { label: string; value: number }[];
}

const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

/** Null unless every value can be drawn. */
export function readChart(payload: Payload | undefined): ChartData | null {
  const title = text(payload?.title);
  if (!title || !Array.isArray(payload?.series) || payload.series.length === 0) return null;
  const series: ChartData["series"] = [];
  for (const raw of payload.series as unknown[]) {
    const { label, value } = (raw ?? {}) as Payload;
    const name = text(label);
    if (!name || typeof value !== "number" || !Number.isFinite(value)) return null;
    series.push({ label: name, value });
  }
  return { title, unit: text(payload.unit) ?? "", series };
}

export function InvalidContent() {
  return <p className="invalid">Contenido no válido</p>;
}

function Img({ src, alt }: { src: string; alt: string }) {
  return <img src={assetUrl(src)} alt={alt} width={1600} height={900} />;
}

function Heading({ p }: { p: Payload }) {
  const title = text(p.title);
  if (!title) return <InvalidContent />;
  const subtitle = text(p.subtitle);
  return (
    <header data-length={title.length > 42 ? "longest" : title.length > 22 ? "long" : "short"}>
      <h2 className="title">{title}</h2>
      {subtitle && <p className="subtitle">{subtitle}</p>}
    </header>
  );
}

function Metric({ p }: { p: Payload }) {
  const label = text(p.label);
  const value = text(p.value);
  if (!label || !value) return <InvalidContent />;
  const detail = text(p.detail);
  return (
    <div className="metric">
      <p className="label">{label}</p>
      <p className="value">{value}</p>
      {detail && <p className="detail">{detail}</p>}
    </div>
  );
}

function Code({ p }: { p: Payload }) {
  const code = text(p.code);
  if (!code) return <InvalidContent />;
  return (
    <pre>
      <code>{code}</code>
    </pre>
  );
}

export function ChartRows({ chart }: { chart: ChartData }) {
  const max = Math.max(0, ...chart.series.map((r) => r.value));
  return (
    <figure className="chart-rows">
      <figcaption>{chart.title}</figcaption>
      <ul>
        {chart.series.map((r) => (
          <li key={r.label}>
            <span>{r.label}</span>
            <strong>{`${r.value} ${chart.unit}`.trim()}</strong>
            <div className="track" aria-hidden>
              <div data-bar style={{ width: `${max > 0 ? (Math.max(0, r.value) / max) * 100 : 0}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </figure>
  );
}

function ImageStep({ p }: { p: Payload }) {
  const caption = text(p.caption);
  const url = text(p.asset_url);
  if (!caption || !url) return <InvalidContent />;
  return (
    <figure className="image">
      <Img src={url} alt={caption} />
      <figcaption>{caption}</figcaption>
    </figure>
  );
}

/** Pre-approved content, rendered as is. The stage and the HUD style the same markup. No entrance animation: the stage owns motion. */
export function StepContent({ step }: { step: ManifestStep }) {
  const p = step.payload ?? {};
  switch (step.component_type) {
    case "heading":
      return <Heading p={p} />;
    case "metric_card":
      return <Metric p={p} />;
    case "code_block":
      return <Code p={p} />;
    case "micro_3d_chart": {
      const chart = readChart(p);
      return chart ? <ChartRows chart={chart} /> : <InvalidContent />;
    }
    case "image":
      return <ImageStep p={p} />;
    default:
      return <InvalidContent />;
  }
}

export function QaCardContent({ card }: { card: QaCard }) {
  const c = card.card_payload ?? {};
  const title = text(c.title);
  if (!title) return <InvalidContent />;
  const fact = text(c.key_fact);
  const img = text(c.visual_asset_url);
  const source = text(c.source);
  return (
    <article className="qa-card" data-image={img ? "" : undefined}>
      <h2 className="title">{title}</h2>
      {fact && <p className="fact">{fact}</p>}
      {img && <Img src={img} alt={title} />}
      {source && <p className="source">{`Fuente: ${source}`}</p>}
    </article>
  );
}
