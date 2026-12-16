import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  DEFAULT_SEMANTIC_TIMEOUT_MS,
  DEFAULT_TRANSITION_COOLDOWN_MS,
  DEFAULT_UNDO_BLACKLIST_MS,
  RouterEngine,
  buildSlidingWindow,
  createWhitelist,
  parseRouterProviderDecision
} from "../src/index.js";
import type {
  ActiveStateSyncEvent,
  Manifest,
  RouterProvider,
  RouterProviderContext,
  RouterProviderDecision
} from "../src/index.js";

function loadExampleManifest(): Manifest {
  const url = new URL("../../../examples/manifest.example.json", import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as Manifest;
}

function syncEvent(
  stateVersion: number,
  activeNodeId: string,
  activeStepIndex: number,
  extra: Partial<Pick<ActiveStateSyncEvent, "pinned" | "active_qa_id" | "undo_node_id">> = {}
): ActiveStateSyncEvent {
  return {
    type: "ACTIVE_STATE_SYNC",
    state_version: stateVersion,
    active_node_id: activeNodeId,
    active_step_index: activeStepIndex,
    pinned: extra.pinned ?? false,
    ...(extra.active_qa_id === undefined ? {} : { active_qa_id: extra.active_qa_id }),
    ...(extra.undo_node_id === undefined ? {} : { undo_node_id: extra.undo_node_id })
  };
}

test("buildSlidingWindow applies [0.2, 0.3, 0.5] weights to the last three sentences (R-RT-04)", () => {
  assert.deepEqual(buildSlidingWindow(["s1", "s2", "s3", "s4"]), [
    { text: "s2", weight: 0.2 },
    { text: "s3", weight: 0.3 },
    { text: "s4", weight: 0.5 }
  ]);
  assert.deepEqual(buildSlidingWindow(["s1", "s2"]), [
    { text: "s1", weight: 0.3 },
    { text: "s2", weight: 0.5 }
  ]);
  assert.deepEqual(buildSlidingWindow(["only"]), [{ text: "only", weight: 0.5 }]);
  assert.deepEqual(buildSlidingWindow([" ", ""]), []);
});

test("parseRouterProviderDecision validates structured provider JSON and rejects malformed payloads", () => {
  assert.deepEqual(
    parseRouterProviderDecision({
      decision: "ADVANCE_NODE",
      target_id: "node_metrics",
      confidence: 0.78
    }),
    { decision: "ADVANCE_NODE", target_id: "node_metrics", confidence: 0.78 }
  );
  assert.deepEqual(
    parseRouterProviderDecision({ decision: "REVEAL_STEP", step_index: 0, confidence: 0.6 }),
    { decision: "REVEAL_STEP", step_index: 0, confidence: 0.6 }
  );
  assert.deepEqual(parseRouterProviderDecision({ decision: "HOLD", reason: "rambling" }), {
    decision: "HOLD",
    reason: "rambling"
  });
  assert.deepEqual(parseRouterProviderDecision({ decision: "UNKNOWN" }), { decision: "UNKNOWN" });

  assert.equal(
    parseRouterProviderDecision({ decision: "ADVANCE_NODE", target_id: "", confidence: 0.5 }),
    null
  );
  assert.equal(
    parseRouterProviderDecision({ decision: "ADVANCE_NODE", target_id: "node_metrics", confidence: 1.5 }),
    null
  );
  assert.equal(
    parseRouterProviderDecision({ decision: "REVEAL_STEP", step_index: -1, confidence: 0.5 }),
    null
  );
  assert.equal(parseRouterProviderDecision({ decision: "HOLD", reason: 7 }), null);
  assert.equal(parseRouterProviderDecision("nope"), null);
});

test("RouterEngine lexical lane preloads triggers and advances to the next pending step", () => {
  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);
  let now = 0;
  const engine = new RouterEngine(manifest, whitelist, { now: () => now });

  assert.deepEqual(
    engine.applyActiveStateSync(syncEvent(1, "node_intro", 0), 0),
    { accepted: true, stateVersion: 1 }
  );
  assert.deepEqual(engine.evaluateLexical("siguiente punto", { atMs: 0 }), {
    kind: "PRELOAD",
    lane: "lexical",
    candidate: {
      action: "REVEAL_STEP",
      target_id: "node_intro",
      step_index: 0,
      phrase: "siguiente punto",
      source: "voice_trigger"
    }
  });

  now = 1_200;
  assert.deepEqual(
    engine.applyActiveStateSync(syncEvent(2, "node_intro", 1), now),
    { accepted: true, stateVersion: 2 }
  );
  now = 2_400;
  assert.deepEqual(engine.evaluateLexical("siguiente punto", { atMs: now }), {
    kind: "PRELOAD",
    lane: "lexical",
    candidate: {
      action: "REVEAL_STEP",
      target_id: "node_intro",
      step_index: 1,
      phrase: "siguiente punto",
      source: "voice_trigger"
    }
  });

  now = 2_400;
  assert.deepEqual(
    engine.applyActiveStateSync(syncEvent(3, "node_intro", 2), now),
    { accepted: true, stateVersion: 3 }
  );
  now = 3_600;
  assert.deepEqual(engine.evaluateLexical("siguiente punto", { atMs: now }), {
    kind: "HOLD",
    lane: "lexical",
    reason: "NO_MATCH"
  });
});

test("RouterEngine enforces 1200ms post-transition cooldown but allows immediate UNDO", () => {
  assert.equal(DEFAULT_TRANSITION_COOLDOWN_MS, 1_200);
  assert.equal(DEFAULT_UNDO_BLACKLIST_MS, 9_000);
  assert.ok(DEFAULT_UNDO_BLACKLIST_MS >= 8_000 && DEFAULT_UNDO_BLACKLIST_MS <= 10_000);
  assert.equal(DEFAULT_SEMANTIC_TIMEOUT_MS, 2_500);

  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);
  let now = 1_000;
  const engine = new RouterEngine(manifest, whitelist, { now: () => now });
  engine.applyActiveStateSync(syncEvent(1, "node_arch", 0), now);
  assert.equal(engine.evaluateLexical("veamos los números", { atMs: now }).kind, "PRELOAD");

  now = 2_000;
  assert.deepEqual(engine.applyActiveStateSync(syncEvent(2, "node_metrics", 0), now), {
    accepted: true,
    stateVersion: 2
  });

  now = 3_199;
  assert.deepEqual(engine.evaluateLexical("veamos los números", { atMs: now }), {
    kind: "HOLD",
    lane: "lexical",
    reason: "COOLDOWN"
  });
  now = 3_200;
  assert.equal(engine.evaluateLexical("veamos los números", { atMs: now }).kind, "PRELOAD");

  engine.noteTransitionCompleted(10_000);
  now = 10_001;
  assert.deepEqual(engine.evaluateLexical("volver atrás", { atMs: now }), {
    kind: "UNDO",
    lane: "lexical",
    phrase: "volver atrás",
    reverted_node_id: "node_metrics"
  });
});

test("RouterEngine UNDO blacklists the reverted node for 8-10s and then allows it again", () => {
  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);
  let now = 5_000;
  const engine = new RouterEngine(manifest, whitelist, { now: () => now });
  engine.applyActiveStateSync(syncEvent(1, "node_metrics", 0), now);

  assert.deepEqual(engine.evaluateLexical("volver atrás", { atMs: now }), {
    kind: "UNDO",
    lane: "lexical",
    phrase: "volver atrás",
    reverted_node_id: "node_metrics"
  });
  engine.applyActiveStateSync(
    syncEvent(2, "node_arch", 0, { undo_node_id: "node_metrics" }),
    now
  );

  now = 13_999;
  assert.deepEqual(engine.evaluateLexical("veamos los números", { atMs: now }), {
    kind: "HOLD",
    lane: "lexical",
    reason: "UNDO_BLACKLIST"
  });
  now = 14_000;
  assert.equal(engine.evaluateLexical("veamos los números", { atMs: now }).kind, "PRELOAD");
});

test("RouterEngine semantic lane builds bias context, maps decisions and enforces whitelist", async () => {
  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);
  const engine = new RouterEngine(manifest, whitelist, { now: () => 0 });
  engine.applyActiveStateSync(syncEvent(1, "node_arch", 1), 0);

  let captured: RouterProviderContext | undefined;
  const provider: RouterProvider = {
    async decide(context) {
      captured = context;
      return { decision: "ADVANCE_NODE", target_id: "node_metrics", confidence: 0.82 };
    }
  };
  const result = await engine.evaluateSemantic(
    provider,
    ["uno", "dos", "tres", "cuatro"],
    { atMs: 0 }
  );
  assert.deepEqual(result, {
    kind: "PRELOAD",
    lane: "semantic",
    candidate: {
      action: "GOTO_NODE",
      target_id: "node_metrics",
      confidence: 0.82,
      source: "semantic"
    }
  });
  assert.ok(captured);
  assert.equal(captured.activeNodeId, "node_arch");
  assert.equal(captured.activeStepIndex, 1);
  assert.equal(captured.preferStepReveal, true);
  assert.deepEqual(captured.pendingSteps, [
    { step_index: 1, step_id: "step_arch_code" },
    { step_index: 2, step_id: "step_arch_chart" }
  ]);
  assert.deepEqual(captured.transcriptWindow, [
    { text: "dos", weight: 0.2 },
    { text: "tres", weight: 0.3 },
    { text: "cuatro", weight: 0.5 }
  ]);
  assert.equal(captured.domainContext, manifest.meta.domain_context);
  assert.deepEqual(captured.glossaryBias, manifest.meta.glossary_bias);
  assert.equal(captured.manifestSummary.length, manifest.nodes.length);

  const stepProvider: RouterProvider = {
    async decide() {
      return { decision: "REVEAL_STEP", step_index: 1, confidence: 0.65 };
    }
  };
  assert.deepEqual(await engine.evaluateSemantic(stepProvider, ["siguiente"], { atMs: 0 }), {
    kind: "PRELOAD",
    lane: "semantic",
    candidate: {
      action: "REVEAL_STEP",
      target_id: "node_arch",
      step_index: 1,
      confidence: 0.65,
      source: "semantic"
    }
  });

  const unknownProvider: RouterProvider = {
    async decide() {
      return { decision: "UNKNOWN", reason: "off-domain" };
    }
  };
  assert.deepEqual(await engine.evaluateSemantic(unknownProvider, ["otra cosa"], { atMs: 0 }), {
    kind: "UNKNOWN",
    lane: "semantic",
    reason: "off-domain"
  });

  const holdProvider: RouterProvider = {
    async decide() {
      return { decision: "HOLD" };
    }
  };
  assert.deepEqual(await engine.evaluateSemantic(holdProvider, ["bla"], { atMs: 0 }), {
    kind: "HOLD",
    lane: "semantic",
    reason: "HOLD"
  });

  const invalidTargetProvider: RouterProvider = {
    async decide() {
      return { decision: "ADVANCE_NODE", target_id: "node_unknown", confidence: 0.9 };
    }
  };
  assert.deepEqual(await engine.evaluateSemantic(invalidTargetProvider, ["inventado"], { atMs: 0 }), {
    kind: "HOLD",
    lane: "semantic",
    reason: "NOT_WHITELISTED"
  });

  const malformedProvider: RouterProvider = {
    async decide() {
      return { decision: "ADVANCE_NODE", target_id: "node_metrics", confidence: 2 } as unknown as RouterProviderDecision;
    }
  };
  assert.deepEqual(await engine.evaluateSemantic(malformedProvider, ["mal"], { atMs: 0 }), {
    kind: "HOLD",
    lane: "semantic",
    reason: "INVALID_PROVIDER_DECISION"
  });

  const failingProvider: RouterProvider = {
    async decide() {
      throw new Error("network down");
    }
  };
  assert.deepEqual(await engine.evaluateSemantic(failingProvider, ["fallo"], { atMs: 0 }), {
    kind: "HOLD",
    lane: "semantic",
    reason: "PROVIDER_ERROR"
  });
});

test("RouterEngine fails safe to HOLD when the semantic provider times out (R-RT-10)", async () => {
  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);
  const engine = new RouterEngine(manifest, whitelist, {
    now: () => 0,
    semanticTimeoutMs: 10
  });
  engine.applyActiveStateSync(syncEvent(1, "node_arch", 0), 0);

  let receivedSignal: AbortSignal | undefined;
  const hangingProvider: RouterProvider = {
    decide(_context, options) {
      receivedSignal = options?.signal;
      return new Promise<RouterProviderDecision>(() => {});
    }
  };
  assert.deepEqual(await engine.evaluateSemantic(hangingProvider, ["lento"], { atMs: 0 }), {
    kind: "HOLD",
    lane: "semantic",
    reason: "PROVIDER_TIMEOUT"
  });
  assert.equal(receivedSignal?.aborted, true);
});

test("RouterEngine exposes pending-step priority and allows global jumps once steps are exhausted", async () => {
  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);
  const engine = new RouterEngine(manifest, whitelist, { now: () => 0 });

  engine.applyActiveStateSync(syncEvent(1, "node_metrics", 0), 0);
  const pendingContext = engine.buildSemanticContext(["revisemos esto"]);
  assert.equal(pendingContext.pendingSteps.length, 3);
  assert.equal(pendingContext.preferStepReveal, true);

  assert.deepEqual(engine.applyActiveStateSync(syncEvent(2, "node_metrics", 3), 0), {
    accepted: true,
    stateVersion: 2
  });
  const exhaustedContext = engine.buildSemanticContext(["siguiente tema"]);
  assert.deepEqual(exhaustedContext.pendingSteps, []);
  assert.equal(exhaustedContext.preferStepReveal, false);

  const provider: RouterProvider = {
    async decide() {
      return { decision: "ADVANCE_NODE", target_id: "node_arch", confidence: 0.8 };
    }
  };
  const result = await engine.evaluateSemantic(provider, ["pasemos a la arquitectura"], {
    atMs: 1_200
  });
  assert.equal(result.kind, "PRELOAD");
});

test("RouterEngine pin suppresses automatic candidates but keeps explicit UNDO available", async () => {
  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);
  const engine = new RouterEngine(manifest, whitelist, { now: () => 0 });
  engine.applyActiveStateSync(syncEvent(1, "node_arch", 0, { pinned: true }), 0);

  assert.deepEqual(engine.evaluateLexical("veamos los números", { atMs: 0 }), {
    kind: "HOLD",
    lane: "lexical",
    reason: "PINNED"
  });

  const provider: RouterProvider = {
    async decide() {
      throw new Error("provider should not be called while pinned");
    }
  };
  assert.deepEqual(await engine.evaluateSemantic(provider, ["veamos métricas"], { atMs: 0 }), {
    kind: "HOLD",
    lane: "semantic",
    reason: "PINNED"
  });
  assert.deepEqual(engine.evaluateLexical("volver atrás", { atMs: 0 }), {
    kind: "UNDO",
    lane: "lexical",
    phrase: "volver atrás",
    reverted_node_id: "node_arch"
  });
});
