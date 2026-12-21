import type { Manifest } from "@live-presenter/contracts";
import { assetUrl } from "../manifest";

export interface ApprovalRecord {
  presentationId: string;
  approvedBy: string;
  approvedAt: string;
  fingerprint: string;
}

export type InventoryCheck =
  | { ok: true; fingerprint: string }
  | { ok: false; missingAssets: string[] };

export function listAssets(manifest: Manifest): string[] {
  const urls = new Set<string>();
  for (const node of manifest.nodes) {
    for (const step of node.steps) {
      const url = step.payload?.asset_url;
      if (step.component_type === "image" && typeof url === "string") urls.add(url);
    }
  }
  for (const card of manifest.qa_bank) {
    const url = card.card_payload.visual_asset_url;
    if (url) urls.add(url);
  }
  return [...urls].sort();
}

/** JSON with object keys sorted recursively; array order is kept. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}

/** Fetches one asset. Returns null for anything that is not a non-empty image. */
async function fetchImage(path: string): Promise<Uint8Array | null> {
  try {
    const res = await fetch(assetUrl(path), { cache: "no-store" });
    if (!res.ok || !(res.headers.get("content-type") ?? "").startsWith("image/")) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    return bytes.length > 0 ? bytes : null;
  } catch {
    return null;
  }
}

/** Fetches every asset and hashes the canonical manifest plus asset bytes. An HTML fallback response counts as missing. */
export async function checkInventory(manifest: Manifest): Promise<InventoryCheck> {
  const paths = listAssets(manifest);
  const files = await Promise.all(paths.map(fetchImage));
  const missingAssets = paths.filter((_, i) => files[i] === null);
  if (missingAssets.length > 0) return { ok: false, missingAssets };

  // Every field is length-prefixed (8 bytes), so no byte sequence can shift across a boundary.
  const enc = new TextEncoder();
  // The manifest already fixes the paths and their order.
  const fields = [enc.encode(canonical(manifest)), ...(files as Uint8Array[])];
  const buf = new Uint8Array(fields.reduce((n, f) => n + 8 + f.length, 0));
  const view = new DataView(buf.buffer);
  let at = 0;
  for (const f of fields) {
    view.setBigUint64(at, BigInt(f.length));
    buf.set(f, at + 8);
    at += 8 + f.length;
  }
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
  return { ok: true, fingerprint: [...digest].map((b) => b.toString(16).padStart(2, "0")).join("") };
}

const key = (id: string) => `live-presenter:approval:${id}`;

/** localStorage. The load returns null for missing or malformed records. */
export function loadApproval(presentationId: string): ApprovalRecord | null {
  try {
    const raw = localStorage.getItem(key(presentationId));
    if (!raw) return null;
    const r = JSON.parse(raw) as Record<string, unknown>;
    const { approvedBy, approvedAt, fingerprint } = r;
    if (r.presentationId !== presentationId || typeof approvedBy !== "string" || typeof approvedAt !== "string" || typeof fingerprint !== "string") return null;
    return { presentationId, approvedBy, approvedAt, fingerprint };
  } catch {
    return null;
  }
}

export function saveApproval(record: ApprovalRecord): void {
  localStorage.setItem(key(record.presentationId), JSON.stringify(record));
}
