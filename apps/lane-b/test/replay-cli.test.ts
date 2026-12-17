import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

import { encodeWavPcm16Mono, samplesForDurationMs } from "../src/index.js";

const packageRoot = fileURLToPath(new URL("..", import.meta.url));
const cliPath = fileURLToPath(new URL("../src/harness/run-replay-cli.ts", import.meta.url));

function runCli(args: readonly string[]): ReturnType<typeof spawnSync> {
  return spawnSync(process.execPath, ["--import", "tsx", cliPath, ...args], {
    cwd: packageRoot,
    encoding: "utf8"
  });
}

test("replay CLI preflights WAVs, gates warnings and writes JSON plus Markdown evidence", () => {
  const dir = mkdtempSync(join(tmpdir(), "lane-b-replay-cli-"));
  try {
    const validPath = join(dir, "valid.wav");
    const silentPath = join(dir, "silent.wav");
    const outPath = join(dir, "evidence.json");
    const markdownPath = join(dir, "evidence.md");
    const preflightOutPath = join(dir, "preflight.json");

    writeFileSync(
      validPath,
      encodeWavPcm16Mono(new Int16Array(samplesForDurationMs(500)).fill(2_000))
    );
    writeFileSync(
      silentPath,
      encodeWavPcm16Mono(new Int16Array(samplesForDurationMs(500)))
    );

    const preflightOnly = runCli([
      "--wav",
      validPath,
      "--preflight-only",
      "--format",
      "json",
      "--out",
      preflightOutPath
    ]);
    assert.equal(preflightOnly.status, 0, String(preflightOnly.stderr));
    const preflight = JSON.parse(readFileSync(preflightOutPath, "utf8")) as {
      take: string;
      preflight: { durationMs: number; sampleRate: number; channels: number; warnings: string[] };
    };
    assert.equal(preflight.take, validPath);
    assert.equal(preflight.preflight.durationMs, 500);
    assert.equal(preflight.preflight.sampleRate, 16_000);
    assert.equal(preflight.preflight.channels, 1);
    assert.deepEqual(preflight.preflight.warnings, []);

    const replay = runCli([
      "--provider",
      "simulated",
      "--wav",
      validPath,
      "--pacing",
      "0",
      "--format",
      "json",
      "--out",
      outPath,
      "--markdown-out",
      markdownPath
    ]);
    assert.equal(replay.status, 0, String(replay.stderr));
    assert.match(String(replay.stderr), /\[Preflight\].*ok/);
    const report = JSON.parse(readFileSync(outPath, "utf8")) as {
      providerLabel: string;
      asrMetrics: { finalFrames: number };
    };
    assert.equal(report.providerLabel, "simulated");
    assert.equal(report.asrMetrics.finalFrames, 3);
    const markdown = readFileSync(markdownPath, "utf8");
    assert.match(markdown, /\| Mandatory metric \| Operational definition \| simulated \|/);
    assert.match(markdown, /\| Glossary WER \|.*\| Pending \|/);
    assert.match(markdown, /### Replay harness summary/);

    const blocked = runCli([
      "--provider",
      "simulated",
      "--wav",
      silentPath,
      "--pacing",
      "0",
      "--format",
      "json"
    ]);
    assert.equal(blocked.status, 1);
    assert.match(String(blocked.stderr), /preflight reported warnings/i);
    assert.match(String(blocked.stderr), /--allow-warnings/);

    const confirmed = runCli([
      "--provider",
      "simulated",
      "--wav",
      silentPath,
      "--pacing",
      "0",
      "--allow-warnings",
      "--format",
      "json"
    ]);
    assert.equal(confirmed.status, 0, String(confirmed.stderr));
    assert.match(String(confirmed.stderr), /Audio appears silent/i);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("replay CLI simulated mic_qa role exercises the qa_bank path locally", () => {
  const dir = mkdtempSync(join(tmpdir(), "lane-b-replay-cli-qa-"));
  try {
    const wavPath = join(dir, "take3-qa.wav");
    const outPath = join(dir, "qa.json");
    writeFileSync(
      wavPath,
      encodeWavPcm16Mono(new Int16Array(samplesForDurationMs(300)).fill(1_500))
    );
    const result = runCli([
      "--provider",
      "simulated",
      "--role",
      "mic_qa",
      "--wav",
      wavPath,
      "--pacing",
      "0",
      "--format",
      "json",
      "--out",
      outPath
    ]);
    assert.equal(result.status, 0, String(result.stderr));
    const report = JSON.parse(readFileSync(outPath, "utf8")) as {
      role: string;
      lexicalMetrics: { qaPreloads: number; qaOffInventory: number };
      semanticMetrics: { evaluations: number };
    };
    assert.equal(report.role, "mic_qa");
    assert.equal(report.lexicalMetrics.qaPreloads, 1);
    assert.equal(report.lexicalMetrics.qaOffInventory, 1);
    assert.equal(report.semanticMetrics.evaluations, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
