import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import {
  LOCAL_FIXTURE_MODEL,
  LOCAL_ROUTER_PROBE_UTTERANCES
} from "../src/harness/local-router-fixture-server.js";
import { runRouterProbe } from "../src/harness/run-router-probe.js";

test("local semantic router loopback probe verifies env factory, fixed decisions and HOLD fail-safe", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lane-b-router-probe-"));
  const outPath = join(dir, "probe.json");
  const envBefore = {
    ROUTER_PROVIDER: process.env.ROUTER_PROVIDER,
    ROUTER_API_KEY: process.env.ROUTER_API_KEY,
    ROUTER_MODEL: process.env.ROUTER_MODEL,
    ROUTER_BASE_URL: process.env.ROUTER_BASE_URL
  };
  try {
    const { evidence, allPassed } = await runRouterProbe({ outPath, timeoutMs: 120 });
    assert.equal(allPassed, true);
    assert.equal(evidence.probe_kind, "local-loopback-fixture");
    assert.equal(evidence.manifest, "examples/manifest.example.json");
    assert.ok(
      evidence.environment_probe.provider_from_process_env_before_local_config === "defined" ||
        evidence.environment_probe.provider_from_process_env_before_local_config === "undefined" ||
        evidence.environment_probe.provider_from_process_env_before_local_config === "error"
    );
    assert.equal(evidence.environment_probe.provider_from_process_env_with_local_config, "defined");
    assert.equal(evidence.environment_probe.router_provider, "openai-compatible");
    assert.equal(evidence.environment_probe.router_model, LOCAL_FIXTURE_MODEL);
    assert.match(evidence.environment_probe.router_base_url, /^http:\/\/127\.0\.0\.1:\d+\/v1$/);
    assert.equal(evidence.environment_probe.router_api_key_configured, true);
    assert.equal(evidence.environment_probe.router_api_key_env, "ROUTER_API_KEY");

    assert.equal(evidence.probes.length, LOCAL_ROUTER_PROBE_UTTERANCES.length);
    for (const probe of evidence.probes) {
      assert.equal(probe.passed, true);
      assert.ok(probe.duration_ms >= 0);
    }
    const paraphrase = evidence.probes.find((probe) => probe.id === "paraphrase");
    assert.equal(paraphrase?.result.kind, "PRELOAD");
    assert.equal(paraphrase?.result.candidate.action, "GOTO_NODE");
    assert.equal(paraphrase?.result.candidate.target_id, "node_metrics");

    const negation = evidence.probes.find((probe) => probe.id === "negation_trap");
    assert.deepEqual(negation?.result, {
      kind: "HOLD",
      lane: "semantic",
      reason: "NEGATED_OR_DEFERRED"
    });
    const ambiguous = evidence.probes.find((probe) => probe.id === "ambiguous");
    assert.deepEqual(ambiguous?.result, {
      kind: "HOLD",
      lane: "semantic",
      reason: "AMBIGUOUS"
    });

    assert.equal(evidence.fail_safe.length, 2);
    for (const failure of evidence.fail_safe) {
      assert.equal(failure.passed, true);
    }
    const errorRecord = evidence.fail_safe.find((failure) => failure.id === "error");
    assert.deepEqual(errorRecord?.result, {
      kind: "HOLD",
      lane: "semantic",
      reason: "PROVIDER_ERROR"
    });
    const timeoutRecord = evidence.fail_safe.find((failure) => failure.id === "timeout");
    assert.deepEqual(timeoutRecord?.result, {
      kind: "HOLD",
      lane: "semantic",
      reason: "PROVIDER_TIMEOUT"
    });
    assert.equal(timeoutRecord?.configured_timeout_ms, 120);
    assert.ok((timeoutRecord?.duration_ms ?? 0) >= 50);

    const persisted = JSON.parse(readFileSync(outPath, "utf8")) as { probe_kind: string };
    assert.equal(persisted.probe_kind, "local-loopback-fixture");
    assert.deepEqual(
      {
        ROUTER_PROVIDER: process.env.ROUTER_PROVIDER,
        ROUTER_API_KEY: process.env.ROUTER_API_KEY,
        ROUTER_MODEL: process.env.ROUTER_MODEL,
        ROUTER_BASE_URL: process.env.ROUTER_BASE_URL
      },
      envBefore
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("local semantic router loopback probe supports ROUTER_PROVIDER=gemini with GEMINI_API_KEY", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lane-b-gemini-probe-"));
  const outPath = join(dir, "gemini-probe.json");
  const envBefore = {
    ROUTER_PROVIDER: process.env.ROUTER_PROVIDER,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GOOGLE_API_KEY: process.env.GOOGLE_API_KEY
  };
  try {
    const { evidence, allPassed } = await runRouterProbe({
      outPath,
      timeoutMs: 120,
      providerMode: "gemini"
    });
    assert.equal(allPassed, true);
    assert.equal(evidence.environment_probe.provider_from_process_env_with_local_config, "defined");
    assert.equal(evidence.environment_probe.router_provider, "gemini");
    assert.equal(evidence.environment_probe.router_model, LOCAL_FIXTURE_MODEL);
    assert.match(evidence.environment_probe.router_base_url, /^http:\/\/127\.0\.0\.1:\d+\/v1$/);
    assert.equal(evidence.environment_probe.router_api_key_configured, true);
    assert.equal(evidence.environment_probe.router_api_key_env, "GEMINI_API_KEY");
    assert.equal(evidence.probes.length, LOCAL_ROUTER_PROBE_UTTERANCES.length);
    assert.ok(evidence.probes.every((probe) => probe.passed));
    assert.ok(evidence.fail_safe.every((failure) => failure.passed));
    const paraphrase = evidence.probes.find((probe) => probe.id === "paraphrase");
    assert.equal(paraphrase?.result.kind, "PRELOAD");
    assert.equal(paraphrase?.result.candidate.action, "GOTO_NODE");
    assert.equal(paraphrase?.result.candidate.target_id, "node_metrics");
    const persisted = JSON.parse(readFileSync(outPath, "utf8")) as {
      environment_probe: { router_provider: string };
    };
    assert.equal(persisted.environment_probe.router_provider, "gemini");
    assert.deepEqual(
      {
        ROUTER_PROVIDER: process.env.ROUTER_PROVIDER,
        GEMINI_API_KEY: process.env.GEMINI_API_KEY,
        GOOGLE_API_KEY: process.env.GOOGLE_API_KEY
      },
      envBefore
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
