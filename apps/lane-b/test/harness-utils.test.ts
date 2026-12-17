import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  SimulatedAsrProvider,
  VirtualReplayClock,
  encodeWavPcm16Mono,
  formatReplayEvidenceMarkdown,
  preflightWavBuffer,
  runWavReplay,
  samplesForDurationMs
} from "../src/index.js";
import type { Manifest } from "../src/index.js";

function loadExampleManifest(): Manifest {
  const url = new URL("../../../examples/manifest.example.json", import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as Manifest;
}

test("preflightWavBuffer reports duration and average/peak RMS for valid PCM16 mono 16 kHz audio", () => {
  const silence = new Int16Array(samplesForDurationMs(100));
  const tone = new Int16Array(samplesForDurationMs(100)).fill(16_384);
  const samples = new Int16Array(silence.length + tone.length);
  samples.set(silence, 0);
  samples.set(tone, silence.length);

  const report = preflightWavBuffer(encodeWavPcm16Mono(samples));

  assert.equal(report.durationMs, 200);
  assert.equal(report.sampleCount, 3_200);
  assert.equal(report.sampleRate, 16_000);
  assert.equal(report.channels, 1);
  // Overall RMS across half silence + half 0.5 constant amplitude: 0.5 / sqrt(2).
  assert.ok(Math.abs(report.averageRms - 0.5 / Math.SQRT2) < 1e-4);
  // Peak 20 ms window RMS sees the constant 0.5 tone.
  assert.ok(Math.abs(report.peakRms - 0.5) < 1e-4);
  assert.ok(Math.abs(report.peakAmplitude - 0.5) < 1e-4);
  assert.equal(report.clippedSampleCount, 0);
  assert.equal(report.silent, false);
  assert.equal(report.clipped, false);
  assert.deepEqual(report.warnings, []);
});

test("preflightWavBuffer warns on silent and clipped recordings and rejects invalid WAVs", () => {
  const silent = preflightWavBuffer(encodeWavPcm16Mono(new Int16Array(samplesForDurationMs(300))));
  assert.equal(silent.silent, true);
  assert.equal(silent.averageRms, 0);
  assert.equal(silent.peakRms, 0);
  assert.ok(silent.warnings.some((warning) => /silent/i.test(warning)));
  assert.ok(silent.warnings.some((warning) => /ASR credits/i.test(warning)));

  const clippedSamples = new Int16Array(samplesForDurationMs(200));
  clippedSamples[0] = 32_767;
  clippedSamples[1] = -32_768;
  const clipped = preflightWavBuffer(encodeWavPcm16Mono(clippedSamples));
  assert.equal(clipped.clipped, true);
  assert.equal(clipped.clippedSampleCount, 2);
  assert.ok(clipped.warnings.some((warning) => /clipped/i.test(warning)));
  assert.equal(clipped.peakAmplitude, 1);

  const wrongRate = encodeWavPcm16Mono(new Int16Array(16), 48_000);
  assert.throws(() => preflightWavBuffer(wrongRate), /16000 Hz/);
  assert.throws(() => preflightWavBuffer(new Uint8Array(10)), /shorter than minimum/);
});

test("formatReplayEvidenceMarkdown maps replay reports to the D-07 table and keeps missing metrics Pending", async () => {
  const manifest = loadExampleManifest();
  const wavBytes = encodeWavPcm16Mono(new Int16Array(samplesForDurationMs(300)).fill(2_000));
  const clock = new VirtualReplayClock(0);
  const provider = new SimulatedAsrProvider([
    {
      text: "ahora en el pipeline, veamos los números",
      language: "es-en",
      partials: ["ahora en el pipeline"]
    },
    {
      text: "aún no veamos los números",
      language: "es",
      partials: ["aún no veamos"]
    },
    {
      text: "volver atrás",
      language: "es",
      partials: ["volver"]
    }
  ]);

  const report = await runWavReplay({
    wavBytes,
    manifest,
    provider,
    providerLabel: "simulated:test",
    chunkDurationMs: 50,
    pacingMultiplier: 1.0,
    clock,
    activeNodeId: "node_arch",
    activeStepIndex: 0
  });

  const markdown = formatReplayEvidenceMarkdown([report]);
  assert.match(markdown, /\| Mandatory metric \| Operational definition \| simulated:test \|/);
  assert.match(markdown, /\| Trigger precision \/ recall \| Positive manifest trigger phrases \(Take 1\) \| Pending \|/);
  assert.match(markdown, /\| False positives on traps \| Negations, rhetorical\/partial traps \(Take 3\) \| Pending \|/);
  assert.match(markdown, /\| Glossary WER \| Error on `glossary_bias` terms and polysemy \(Take 2\) \| Pending \|/);
  assert.match(markdown, /\| Code-switching WER \| Error on Spanish\/English mixed segments \(Take 2\) \| Pending \|/);
  assert.match(markdown, /\| Projected cost\/hour \| Measured stream time \+ provider add-ons \| Pending \|/);
  assert.match(markdown, /\| Fail-safe to `HOLD` \| Network cut \/ 429 \/ timeout > 3 s keeps manual controls active \| Pending \|/);
  assert.match(markdown, /\| Partial→final stability \| Retraction rate and same `segment_id` continuity \| 0\/3 segments retracted \(0%\)/);
  assert.match(markdown, /\| ASR partial latency p50\/p95 \| Audio word end → first partial \| p50 0 ms \/ p95 0 ms \(n=3\) \|/);
  assert.match(markdown, /\| ASR final latency p50\/p95 \| Speech end → final event \| p50 0 ms \/ p95 0 ms \(n=3\) \|/);
  assert.match(markdown, /### Replay harness summary/);
  assert.match(markdown, /partials=3, finals=3, segments=3, retractions=0, latePartials=0, degraded=0/);
  assert.match(markdown, /evaluations=6, preloads=1, undos=1/);

  // CLI multi-take JSON wrappers and mic_qa role labels are accepted too.
  const wrapped = formatReplayEvidenceMarkdown([
    { take: "take1.wav", report },
    { take: "take2.wav", report },
    { take: "take3-qa.wav", report: { ...report, role: "mic_qa", providerLabel: "simulated:test" } }
  ]);
  assert.match(wrapped, /\| simulated:test \| simulated:test \(mic_qa\) \|/);
  assert.match(wrapped, /2 \(take1\.wav, take2\.wav\)/);

  const empty = formatReplayEvidenceMarkdown([]);
  assert.match(empty, /Pending/);
});
