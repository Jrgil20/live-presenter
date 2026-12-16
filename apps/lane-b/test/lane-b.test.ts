import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { buildPresenterAudioConfig, createWhitelist, matchLexicalDecision, normalizeTranscript, ActiveStateSyncTracker } from "../src/index.js";
import type { Manifest } from "../src/index.js";

function loadExampleManifest(): Manifest {
  const url = new URL("../../../examples/manifest.example.json", import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as Manifest;
}

test("whitelist rejects unapproved manifests (R-CI-02)", () => {
  const manifest = loadExampleManifest();
  manifest.meta.approved = false;
  assert.throws(() => createWhitelist(manifest), /not approved/);
});

test("whitelist exposes only manifest inventory", () => {
  const whitelist = createWhitelist(loadExampleManifest());
  assert.equal(whitelist.hasNode("node_metrics"), true);
  assert.equal(whitelist.hasNode("node_unknown"), false);
  assert.equal(whitelist.hasQaCard("qa_latency"), true);
  assert.equal(whitelist.hasStep("node_metrics", 2), true);
  assert.equal(whitelist.hasStep("node_metrics", 99), false);
});

test("lexical lane preloads voice trigger instead of executing it (R-RT-09)", () => {
  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);
  const decision = matchLexicalDecision(manifest, whitelist, "Veamos los números", "node_arch");
  assert.deepEqual(decision, {
    kind: "PRELOAD",
    candidate: {
      action: "GOTO_NODE",
      target_id: "node_metrics",
      phrase: "veamos los números",
      source: "voice_trigger"
    }
  });
});

test("lexical lane executes UNDO immediately", () => {
  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);
  assert.deepEqual(matchLexicalDecision(manifest, whitelist, "volver atrás"), {
    kind: "UNDO",
    phrase: "volver atrás"
  });
});

test("lexical lane abstains on negated and unmatched speech", () => {
  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);
  assert.deepEqual(matchLexicalDecision(manifest, whitelist, "hoy no veamos los números"), { kind: "HOLD" });
  assert.deepEqual(matchLexicalDecision(manifest, whitelist, "buenos días a todos"), { kind: "HOLD" });
});

test("normalization handles accents and punctuation", () => {
  assert.equal(normalizeTranscript("  ¿Veamos los números…? "), "veamos los numeros");
});

test("active state sync accepts increasing versions and rejects stale/unknown state", () => {
  const whitelist = createWhitelist(loadExampleManifest());
  const tracker = new ActiveStateSyncTracker(whitelist);
  assert.deepEqual(
    tracker.apply({ type: "ACTIVE_STATE_SYNC", state_version: 1, active_node_id: "node_metrics", active_step_index: 0, pinned: false }),
    { accepted: true, stateVersion: 1 }
  );
  assert.deepEqual(
    tracker.apply({ type: "ACTIVE_STATE_SYNC", state_version: 1, active_node_id: "node_metrics", active_step_index: 0, pinned: false }),
    { accepted: false, reason: "STALE_VERSION" }
  );
  assert.deepEqual(
    tracker.apply({ type: "ACTIVE_STATE_SYNC", state_version: 2, active_node_id: "node_unknown", active_step_index: 0, pinned: false }),
    { accepted: false, reason: "NOT_WHITELISTED" }
  );
});

test("presenter audio constraints enforce echoCancellation and noiseSuppression (R-AU-04)", () => {
  assert.deepEqual(buildPresenterAudioConfig(), {
    role: "mic_presenter",
    constraints: { echoCancellation: true, noiseSuppression: true }
  });
});
