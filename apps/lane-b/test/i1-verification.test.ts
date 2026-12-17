import assert from "node:assert/strict";
import { test } from "node:test";

import { runI1VerificationHarness } from "../src/harness/i1-verification.js";

test("I1 automated loopback harness verifies state sync, /trace order, HOLD abstention and undo blacklist", async () => {
  const report = await runI1VerificationHarness({ generatedAt: "2026-12-16T00:00:00.000Z" });
  assert.equal(report.contract_version, "0.3.0");
  assert.equal(report.scope, "local-loopback-protocol-harness");
  assert.deepEqual(
    report.checks.map((check) => check.id),
    [
      "hold_emits_no_candidate_or_trace",
      "state_sync_tracks_hud_and_trace_order_preserved",
      "undo_executes_immediately_during_cooldown",
      "undo_blacklist_blocks_then_expires"
    ]
  );
  assert.equal(report.passed, true, JSON.stringify(report.checks, null, 2));
});
