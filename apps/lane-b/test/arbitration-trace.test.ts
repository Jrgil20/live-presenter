import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  RouterEngine,
  TransitionTrace,
  UtteranceArbitrator,
  createWhitelist
} from "../src/index.js";
import type {
  ActiveStateSyncEvent,
  Manifest,
  RouterProvider,
  RouterProviderDecision,
  StateTransitionEvent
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

test("TransitionTrace records only executed whitelisted STATE_TRANSITION events as chronological JSON array (R-SC-06)", () => {
  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);
  const trace = new TransitionTrace(whitelist);

  assert.deepEqual(
    trace.record({ type: "GOTO_NODE", target_id: "node_metrics", transition_ms: 450 }),
    { recorded: true }
  );
  assert.deepEqual(
    trace.record({ type: "REVEAL_STEP", target_id: "node_metrics", step_index: 1, transition_ms: 200 }),
    { recorded: true }
  );
  assert.deepEqual(
    trace.record({ type: "SHOW_QA_CARD", target_id: "qa_latency", transition_ms: 220 }),
    { recorded: true }
  );

  // Reject non-whitelisted targets and out-of-range steps.
  assert.deepEqual(
    trace.record({ type: "GOTO_NODE", target_id: "node_invented", transition_ms: 450 }),
    { recorded: false, reason: "NOT_WHITELISTED" }
  );
  assert.deepEqual(
    trace.record({ type: "REVEAL_STEP", target_id: "node_metrics", step_index: 99, transition_ms: 200 }),
    { recorded: false, reason: "NOT_WHITELISTED" }
  );
  // Reject non-STATE_TRANSITION events at runtime.
  assert.deepEqual(
    trace.record({ type: "ANTICIPATING", candidate_node_id: "node_metrics", confidence: 0.9 } as unknown as StateTransitionEvent),
    { recorded: false, reason: "INVALID_EVENT_TYPE" }
  );

  const parsed = JSON.parse(trace.toJsonString()) as StateTransitionEvent[];
  assert.deepEqual(parsed, [
    { type: "GOTO_NODE", target_id: "node_metrics", transition_ms: 450 },
    { type: "REVEAL_STEP", target_id: "node_metrics", step_index: 1, transition_ms: 200 },
    { type: "SHOW_QA_CARD", target_id: "qa_latency", transition_ms: 220 }
  ]);
});

test("UtteranceArbitrator resolves competing lexical and semantic results to a single action per utterance (B6)", async () => {
  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);
  let now = 0;
  const engine = new RouterEngine(manifest, whitelist, { now: () => now });
  const trace = new TransitionTrace(whitelist);
  const arbitrator = new UtteranceArbitrator(engine, trace, { now: () => now });
  arbitrator.applyActiveStateSync(syncEvent(1, "node_arch", 0), now);

  // Lexical lane resolves seg_01 first.
  const lex = arbitrator.evaluateLexicalFrame(
    {
      type: "TRANSCRIPT_UPDATE",
      segment_id: "seg_01",
      text: "veamos los números",
      is_final: true,
      language: "es"
    },
    { atMs: 100 }
  );
  assert.equal(lex.kind, "PRELOAD");
  assert.equal(lex.ticket.candidate.target_id, "node_metrics");

  // Competing semantic result for the same utterance seg_01 is suppressed.
  let semanticCalled = false;
  const competingProvider: RouterProvider = {
    async decide() {
      semanticCalled = true;
      return { decision: "ADVANCE_NODE", target_id: "node_problem", confidence: 0.9 };
    }
  };
  const sem = await arbitrator.evaluateSemanticUtterance(
    "seg_01",
    competingProvider,
    ["veamos los números"],
    { startedAtMs: 200, completedAtMs: 1_200 }
  );
  assert.deepEqual(sem, {
    kind: "HOLD",
    result: { kind: "HOLD", lane: "semantic", reason: "UTTERANCE_ALREADY_RESOLVED" }
  });
  assert.equal(semanticCalled, false);
});

test("UtteranceArbitrator accepts valid suggestion delayed >900 ms and rejects one invalidated by UNDO during the delay (D6)", async () => {
  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);
  let now = 0;
  const engine = new RouterEngine(manifest, whitelist, { now: () => now });
  const trace = new TransitionTrace(whitelist);
  const arbitrator = new UtteranceArbitrator(engine, trace, { now: () => now });
  arbitrator.applyActiveStateSync(syncEvent(1, "node_arch", 0), now);

  // Case A: valid semantic suggestion delayed 1,400 ms (> 900 ms) with no UNDO -> accepted.
  let resolveA!: (value: RouterProviderDecision) => void;
  const delayedProviderA: RouterProvider = {
    decide() {
      return new Promise<RouterProviderDecision>((resolve) => {
        resolveA = resolve;
      });
    }
  };
  const promiseA = arbitrator.evaluateSemanticUtterance(
    "seg_delayed_ok",
    delayedProviderA,
    ["revisemos las cifras de rendimiento"],
    { startedAtMs: 100 }
  );
  now = 1_500; // 1,400 ms elapsed (> 900 ms).
  resolveA({ decision: "ADVANCE_NODE", target_id: "node_metrics", confidence: 0.85 });
  const resA = await promiseA;
  assert.equal(resA.kind, "PRELOAD");
  assert.equal(resA.ticket.candidate.target_id, "node_metrics");
  assert.equal(arbitrator.validateSuggestion(resA.ticket.suggestionId, 1_600).valid, true);

  // Case B: semantic suggestion delayed 1,400 ms, but UNDO occurs mid-flight -> rejected.
  let resolveB!: (value: RouterProviderDecision) => void;
  const delayedProviderB: RouterProvider = {
    decide() {
      return new Promise<RouterProviderDecision>((resolve) => {
        resolveB = resolve;
      });
    }
  };
  now = 2_000;
  const promiseB = arbitrator.evaluateSemanticUtterance(
    "seg_delayed_undone",
    delayedProviderB,
    ["hablemos del problema"],
    { startedAtMs: 2_000 }
  );
  // UNDO occurs at t = 2_500 while semantic request is still in flight.
  now = 2_500;
  arbitrator.applyManualOverride({ type: "UNDO_LAST_TRANSITION", target_id: "node_arch" }, 2_500);
  // Previously emitted ticket A is also invalidated by the UNDO epoch bump.
  assert.deepEqual(arbitrator.validateSuggestion(resA.ticket.suggestionId, 2_600), {
    valid: false,
    reason: "INVALIDATED_BY_UNDO"
  });

  now = 3_400; // 1,400 ms delay.
  resolveB({ decision: "ADVANCE_NODE", target_id: "node_problem", confidence: 0.88 });
  const resB = await promiseB;
  assert.deepEqual(resB, {
    kind: "HOLD",
    result: { kind: "HOLD", lane: "semantic", reason: "INVALIDATED_BY_UNDO" }
  });
  // Unexecuted / invalidated suggestions never enter TransitionTrace.
  assert.equal(trace.size, 0);
});

test("cooldown starts on transition completion, not preload, and TransitionTrace logs executed transitions only (R-RT-05, R-SC-06)", () => {
  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);
  let now = 0;
  const engine = new RouterEngine(manifest, whitelist, { now: () => now });
  const trace = new TransitionTrace(whitelist);
  const arbitrator = new UtteranceArbitrator(engine, trace, { now: () => now });
  arbitrator.applyActiveStateSync(syncEvent(1, "node_arch", 0), now);

  // Preload at t = 100 does not start cooldown or write to trace.
  now = 100;
  const lex = arbitrator.evaluateLexicalFrame(
    {
      type: "TRANSCRIPT_UPDATE",
      segment_id: "seg_10",
      text: "veamos los números",
      is_final: true,
      language: "es"
    },
    { atMs: 100 }
  );
  assert.equal(lex.kind, "PRELOAD");
  assert.equal(engine.isInCooldown(100), false);
  assert.equal(trace.size, 0);

  // Transition completes at t = 1_050 (after 450 ms animation) -> starts 1,200 ms cooldown until 2_250.
  now = 1_050;
  const recorded = arbitrator.recordExecutedTransition(
    { type: "GOTO_NODE", target_id: "node_metrics", transition_ms: 450 },
    { suggestionId: lex.ticket.suggestionId, completedAtMs: 1_050 }
  );
  assert.deepEqual(recorded, { recorded: true, completedAtMs: 1_050 });
  assert.equal(trace.size, 1);
  assert.equal(engine.isInCooldown(2_249), true);
  assert.equal(engine.isInCooldown(2_250), false);

  // Re-accepting the same suggestion ticket is rejected (D3 accept-once).
  assert.deepEqual(
    arbitrator.recordExecutedTransition(
      { type: "GOTO_NODE", target_id: "node_metrics", transition_ms: 450 },
      { suggestionId: lex.ticket.suggestionId, completedAtMs: 2_300 }
    ),
    { recorded: false, reason: "ALREADY_ACCEPTED" }
  );
  assert.equal(trace.size, 1);
});
