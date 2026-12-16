import type { Manifest } from "../contracts";

export interface ApprovalRecord {
  presentationId: string;
  approvedBy: string;
  approvedAt: string;
  fingerprint: string;
}

export type InventoryCheck =
  | { ok: true; fingerprint: string }
  | { ok: false; missingAssets: string[] };

export function listAssets(_manifest: Manifest): string[] {
  throw new Error("not implemented");
}

/** Fetches every asset and hashes the canonical manifest plus asset bytes. An HTML fallback response counts as missing. */
export function checkInventory(_manifest: Manifest): Promise<InventoryCheck> {
  throw new Error("not implemented");
}

/** localStorage. The load returns null for missing or malformed records. */
export function loadApproval(_presentationId: string): ApprovalRecord | null {
  throw new Error("not implemented");
}

export function saveApproval(_record: ApprovalRecord): void {
  throw new Error("not implemented");
}
