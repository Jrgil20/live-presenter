import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { createWhitelist, type Manifest } from "../src/index.js";

function loadExampleManifest(): Manifest {
  const url = new URL("../../../examples/manifest.example.json", import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as Manifest;
}

test("whitelist rejects unapproved manifests (R-CI-02)", () => {
  const manifest = loadExampleManifest();
  manifest.meta.approved = false;
  assert.throws(() => createWhitelist(manifest), /not approved/);
});

test("whitelist exposes only manifest nodes, steps and QA cards (R-CI-03)", () => {
  const whitelist = createWhitelist(loadExampleManifest());
  assert.equal(whitelist.hasNode("node_metrics"), true);
  assert.equal(whitelist.hasNode("node_unknown"), false);
  assert.equal(whitelist.hasQaCard("qa_latency"), true);
  assert.equal(whitelist.hasQaCard("qa_unknown"), false);
  assert.equal(whitelist.hasStep("node_metrics", 2), true);
  assert.equal(whitelist.hasStep("node_metrics", 99), false);
  assert.equal(whitelist.hasStep("node_unknown", 0), false);
});
