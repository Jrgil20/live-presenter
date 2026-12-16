import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  SimulatedAsrProvider,
  VirtualReplayClock,
  decodeWavPcm16Mono,
  encodeWavPcm16Mono,
  formatReplayReportConsole,
  formatReplayReportJson,
  runWavReplay,
  samplesForDurationMs
} from "../src/index.js";
import type { Manifest, RouterProvider } from "../src/index.js";

function loadExampleManifest(): Manifest {
  const url = new URL("../../../examples/manifest.example.json", import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as Manifest;
}

test("WAV codec encodes and decodes PCM16 mono 16 kHz and skips extra RIFF chunks", () => {
  const samples = Int16Array.from([0, 1200, -1200, 32767, -32768, 42]);
  const wav = encodeWavPcm16Mono(samples, 16_000);
  const decoded = decodeWavPcm16Mono(wav);
  assert.equal(decoded.sampleRate, 16_000);
  assert.equal(decoded.channels, 1);
  assert.deepEqual(Array.from(decoded.samples), Array.from(samples));

  // Inject an odd-sized JUNK chunk between fmt and data to verify 2-byte RIFF padding.
  const junkChunk = new Uint8Array([
    0x4a, 0x55, 0x4e, 0x4b, // "JUNK"
    3, 0, 0, 0, // size = 3 (requires 1 pad byte)
    1, 2, 3, 0
  ]);
  const withJunk = new Uint8Array(wav.length + junkChunk.length);
  withJunk.set(wav.subarray(0, 36), 0);
  withJunk.set(junkChunk, 36);
  withJunk.set(wav.subarray(36), 36 + junkChunk.length);
  const view = new DataView(withJunk.buffer);
  view.setUint32(4, withJunk.length - 8, true);

  const decodedWithJunk = decodeWavPcm16Mono(withJunk);
  assert.deepEqual(Array.from(decodedWithJunk.samples), Array.from(samples));
});

test("WAV decoder rejects non-16kHz, stereo and non-PCM buffers", () => {
  const wrongRate = encodeWavPcm16Mono(Int16Array.from([1, 2, 3]), 48_000);
  assert.throws(() => decodeWavPcm16Mono(wrongRate), /16000 Hz/);

  const stereo = encodeWavPcm16Mono(Int16Array.from([1, 2, 3, 4]), 16_000);
  new DataView(stereo.buffer).setUint16(22, 2, true);
  assert.throws(() => decodeWavPcm16Mono(stereo), /mono/);

  assert.throws(() => decodeWavPcm16Mono(new Uint8Array(12)), /shorter than minimum/);
});

test("runWavReplay paces chunks at 1.0x with VirtualReplayClock and separates ASR, lexical and semantic clocks", async () => {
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

  const semanticProvider: RouterProvider = {
    async decide(context) {
      clock.advance(25);
      const latest = context.transcriptWindow.at(-1)?.text ?? "";
      if (latest.includes("pipeline")) {
        return { decision: "ADVANCE_NODE", target_id: "node_metrics", confidence: 0.85 };
      }
      return { decision: "HOLD", reason: "negated or undo" };
    }
  };

  const report = await runWavReplay({
    wavBytes,
    manifest,
    provider,
    providerLabel: "simulated-test",
    semanticProvider,
    chunkDurationMs: 50,
    pacingMultiplier: 1.0,
    clock,
    activeNodeId: "node_arch",
    activeStepIndex: 0
  });

  assert.equal(report.audioDurationMs, 300);
  assert.equal(report.chunksSent, 6);
  // 5 inter-chunk sleeps of 50 ms each at 1.0x pacing.
  assert.deepEqual(clock.sleepsMs, [50, 50, 50, 50, 50]);
  assert.equal(report.asrMetrics.partialFrames, 3);
  assert.equal(report.asrMetrics.finalFrames, 3);
  assert.equal(report.asrMetrics.uniqueSegments, 3);
  assert.equal(report.asrMetrics.latePartialsAfterFinal, 0);
  assert.equal(report.lexicalMetrics.evaluations, 6);
  assert.equal(report.lexicalMetrics.preloads, 1);
  assert.equal(report.lexicalMetrics.undos, 1);
  assert.equal(report.semanticMetrics.evaluations, 3);
  assert.equal(report.semanticMetrics.processingLatency.p50Ms, 25);
  // ASR delivery latency stays isolated from the 25 ms semantic router clock.
  assert.equal(report.asrMetrics.deliveryLatency.maxMs, 0);

  const json = formatReplayReportJson(report);
  const parsed = JSON.parse(json) as { providerLabel: string };
  assert.equal(parsed.providerLabel, "simulated-test");
  const consoleText = formatReplayReportConsole(report);
  assert.match(consoleText, /ASR clock:/);
  assert.match(consoleText, /Lexical\/QA clock:/);
  assert.match(consoleText, /Semantic clock:/);
});

test("runWavReplay supports isolated mic_qa role against qa_bank", async () => {
  const manifest = loadExampleManifest();
  const wavBytes = encodeWavPcm16Mono(new Int16Array(samplesForDurationMs(200)).fill(1_500));
  const clock = new VirtualReplayClock(0);
  const provider = new SimulatedAsrProvider([
    { text: "¿Cuál es la latencia real?", language: "es", partials: [] },
    { text: "¿Cuánto cuesta el plan enterprise?", language: "es", partials: [] }
  ]);

  const report = await runWavReplay({
    wavBytes,
    manifest,
    provider,
    providerLabel: "simulated-qa",
    role: "mic_qa",
    chunkDurationMs: 50,
    pacingMultiplier: 1.0,
    clock
  });

  assert.equal(report.role, "mic_qa");
  assert.equal(report.lexicalMetrics.qaPreloads, 1);
  assert.equal(report.lexicalMetrics.qaOffInventory, 1);
  assert.equal(report.semanticMetrics.evaluations, 0);
});
