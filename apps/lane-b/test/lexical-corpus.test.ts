import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  LABELED_TRANSCRIPT_CORPUS,
  RouterEngine,
  createWhitelist,
  matchLexicalDecision
} from "../src/index.js";
import type { Manifest, TranscriptUpdateEvent } from "../src/index.js";

function loadExampleManifest(): Manifest {
  const url = new URL("../../../examples/manifest.example.json", import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as Manifest;
}

function frame(
  segmentId: string,
  text: string,
  isFinal: boolean,
  language = "es"
): TranscriptUpdateEvent {
  return {
    type: "TRANSCRIPT_UPDATE",
    segment_id: segmentId,
    text,
    is_final: isFinal,
    language
  };
}

test("labeled transcript corpus covers all required categories and matches lexical expectations (B1/B3)", () => {
  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);

  const categories = new Set(LABELED_TRANSCRIPT_CORPUS.map((entry) => entry.category));
  for (const required of [
    "literal_trigger",
    "paraphrase",
    "negation",
    "deferred",
    "quoted_or_cited",
    "code_switching",
    "rhetorical_question",
    "unknown_topic"
  ] as const) {
    assert.equal(categories.has(required), true, `missing category ${required}`);
  }

  for (const item of LABELED_TRANSCRIPT_CORPUS) {
    const decision = matchLexicalDecision(
      manifest,
      whitelist,
      item.transcript,
      item.activeNodeId,
      item.activeStepIndex
    );

    if (item.expectedLexical === "HOLD") {
      assert.equal(decision.kind, "HOLD", `case ${item.id} (${item.transcript}) expected HOLD`);
      continue;
    }
    if (item.expectedLexical === "UNDO") {
      assert.equal(decision.kind, "UNDO", `case ${item.id} (${item.transcript}) expected UNDO`);
      continue;
    }

    assert.equal(decision.kind, "PRELOAD", `case ${item.id} (${item.transcript}) expected PRELOAD`);
    assert.equal(decision.candidate.action, item.expectedLexical.action, `case ${item.id} action`);
    assert.equal(decision.candidate.target_id, item.expectedLexical.target_id, `case ${item.id} target`);
    if (item.expectedLexical.step_index !== undefined && decision.candidate.action === "REVEAL_STEP") {
      assert.equal(decision.candidate.step_index, item.expectedLexical.step_index, `case ${item.id} step`);
    }
  }
});

test("RouterEngine deduplicates repeated partials and prevents corrected partials from firing twice (B3)", () => {
  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);
  const engine = new RouterEngine(manifest, whitelist, { now: () => 0 });

  engine.applyActiveStateSync(
    {
      type: "ACTIVE_STATE_SYNC",
      state_version: 1,
      active_node_id: "node_intro",
      active_step_index: 0,
      pinned: false
    },
    0
  );

  const first = engine.evaluateTranscript(frame("seg_01", "siguiente punto", false), { atMs: 100 });
  assert.equal(first.kind, "PRELOAD");
  assert.equal(first.candidate.action, "REVEAL_STEP");
  assert.equal(first.candidate.step_index, 0);

  // Exact/punctuation repeated partial is deduplicated.
  assert.deepEqual(
    engine.evaluateTranscript(frame("seg_01", "Siguiente punto...", false), { atMs: 150 }),
    { kind: "HOLD", lane: "lexical", reason: "DUPLICATE_PARTIAL" }
  );

  // Even if HUD advances to step 1 while seg_01 is still open and cooldown expires,
  // a corrected partial or final for seg_01 must not trigger a second advance.
  engine.applyActiveStateSync(
    {
      type: "ACTIVE_STATE_SYNC",
      state_version: 2,
      active_node_id: "node_intro",
      active_step_index: 1,
      pinned: false
    },
    200
  );

  assert.deepEqual(
    engine.evaluateTranscript(frame("seg_01", "siguiente punto por favor", false), { atMs: 2_000 }),
    { kind: "HOLD", lane: "lexical", reason: "SEGMENT_ALREADY_TRIGGERED" }
  );
  assert.deepEqual(
    engine.evaluateTranscript(frame("seg_01", "siguiente punto por favor", true), { atMs: 2_100 }),
    { kind: "HOLD", lane: "lexical", reason: "SEGMENT_ALREADY_TRIGGERED" }
  );

  // Late partial arriving after finalization is ignored (R-UI-07 / D-02).
  assert.deepEqual(
    engine.evaluateTranscript(frame("seg_01", "veamos los números", false), { atMs: 2_200 }),
    { kind: "HOLD", lane: "lexical", reason: "FINALIZED_SEGMENT" }
  );
});

test("RouterEngine retracts partial preload when revised into a deferred phrase", () => {
  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);
  const engine = new RouterEngine(manifest, whitelist, { now: () => 0 });
  engine.applyActiveStateSync(
    {
      type: "ACTIVE_STATE_SYNC",
      state_version: 1,
      active_node_id: "node_arch",
      active_step_index: 0,
      pinned: false
    },
    0
  );

  const partial = engine.evaluateTranscript(frame("seg_02", "veamos los números", false), { atMs: 100 });
  assert.equal(partial.kind, "PRELOAD");

  const revised = engine.evaluateTranscript(
    frame("seg_02", "veamos los números más adelante", true),
    { atMs: 400 }
  );
  assert.deepEqual(revised, {
    kind: "HOLD",
    lane: "lexical",
    reason: "PARTIAL_RETRACTED"
  });
});

test("RouterEngine defers partial UNDO until finalization so narrative revision cannot undo a valid step", () => {
  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);
  const engine = new RouterEngine(manifest, whitelist, { now: () => 0 });
  engine.applyActiveStateSync(
    {
      type: "ACTIVE_STATE_SYNC",
      state_version: 1,
      active_node_id: "node_metrics",
      active_step_index: 0,
      pinned: false
    },
    0
  );

  // Partial "volver atrás" does not immediately trigger UNDO before sentence completes.
  assert.deepEqual(
    engine.evaluateTranscript(frame("seg_03", "volver atrás", false), { atMs: 100 }),
    { kind: "HOLD", lane: "lexical", reason: "PARTIAL_UNDO_DEFERRED" }
  );
  assert.equal(engine.isBlacklisted("node_metrics", 100), false);

  // Revised into narrative idiom on final -> HOLD, never undid.
  assert.deepEqual(
    engine.evaluateTranscript(frame("seg_03", "volver atrás en la historia", true), { atMs: 300 }),
    { kind: "HOLD", lane: "lexical", reason: "NO_MATCH" }
  );
  assert.equal(engine.isBlacklisted("node_metrics", 300), false);

  // Genuine finalized UNDO executes immediately and blacklists the reverted node.
  assert.deepEqual(
    engine.evaluateTranscript(frame("seg_04", "volver atrás", true), { atMs: 500 }),
    {
      kind: "UNDO",
      lane: "lexical",
      phrase: "volver atrás",
      reverted_node_id: "node_metrics"
    }
  );
  assert.equal(engine.isBlacklisted("node_metrics", 500), true);
});
