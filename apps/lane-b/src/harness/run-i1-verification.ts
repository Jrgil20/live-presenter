import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { runI1VerificationHarness } from "./i1-verification.js";

function parseOutPath(argv: readonly string[]): string {
  const index = argv.indexOf("--out");
  if (index < 0) {
    return resolve("evidence/i1-automated-verification.json");
  }
  const value = argv[index + 1];
  if (value === undefined || value.length === 0) {
    throw new Error("--out requires a file path");
  }
  return resolve(process.cwd(), value);
}

async function main(): Promise<void> {
  const outPath = parseOutPath(process.argv.slice(2));
  const report = await runI1VerificationHarness();
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(`${report.passed ? "OK" : "FAILED"}: I1 automated harness -> ${outPath}`);
  for (const check of report.checks) {
    console.log(`- ${check.id}: ${check.passed ? "passed" : "failed"}`);
  }
  if (!report.passed) {
    process.exitCode = 1;
  }
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
