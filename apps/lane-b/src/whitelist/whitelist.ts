import type { Manifest, ManifestNode, QaCard } from "../contracts/manifest.js";

export interface Whitelist {
  readonly presentationId: string;
  readonly nodeIds: ReadonlySet<string>;
  readonly qaIds: ReadonlySet<string>;
  hasNode(nodeId: string): boolean;
  hasQaCard(qaId: string): boolean;
  getNode(nodeId: string): ManifestNode | undefined;
  getQaCard(qaId: string): QaCard | undefined;
  hasStep(nodeId: string, stepIndex: number): boolean;
}

/**
 * R-CI-02: only approved manifests may enter a live session.
 * R-CI-03: downstream gate validates every target against this inventory.
 */
export function createWhitelist(manifest: Manifest): Whitelist {
  if (manifest.meta.approved !== true) {
    throw new Error("Manifest is not approved for live sessions (R-CI-02)");
  }

  const nodesById = new Map<string, ManifestNode>();
  for (const node of manifest.nodes) {
    if (nodesById.has(node.topic_id)) {
      throw new Error(`Duplicate topic_id in manifest: ${node.topic_id}`);
    }
    nodesById.set(node.topic_id, node);
  }

  const qaById = new Map<string, QaCard>();
  for (const card of manifest.qa_bank) {
    if (qaById.has(card.qa_id)) {
      throw new Error(`Duplicate qa_id in manifest: ${card.qa_id}`);
    }
    qaById.set(card.qa_id, card);
  }

  return {
    presentationId: manifest.meta.presentation_id,
    nodeIds: new Set(nodesById.keys()),
    qaIds: new Set(qaById.keys()),
    hasNode: (nodeId) => nodesById.has(nodeId),
    hasQaCard: (qaId) => qaById.has(qaId),
    getNode: (nodeId) => nodesById.get(nodeId),
    getQaCard: (qaId) => qaById.get(qaId),
    hasStep: (nodeId, stepIndex) => {
      const node = nodesById.get(nodeId);
      return node !== undefined && Number.isInteger(stepIndex) && stepIndex >= 0 && stepIndex < node.steps.length;
    }
  };
}
