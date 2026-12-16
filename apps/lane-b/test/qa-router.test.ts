import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { QaRouter, RouterEngine, createWhitelist } from "../src/index.js";
import type { Manifest, QaSemanticMatcher } from "../src/index.js";

function loadExampleManifest(): Manifest {
  const url = new URL("../../../examples/manifest.example.json", import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as Manifest;
}

test("QaRouter matches normalized question_patterns from mic_qa exclusively to qa_bank (R-AU-02)", () => {
  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);
  const qaRouter = new QaRouter(manifest, whitelist);

  const latency = qaRouter.evaluateQuestion("Disculpa, ¿cuál es la latencia real del sistema?", {
    role: "mic_qa"
  });
  assert.equal(latency.kind, "PRELOAD_QA");
  assert.equal(latency.candidate.action, "SHOW_QA_CARD");
  assert.equal(latency.candidate.target_id, "qa_latency");
  assert.equal(latency.candidate.source, "question_pattern");

  const offline = qaRouter.evaluateQuestion("¿Qué pasa si estamos en una sala sin conexión wifi?", {
    role: "mic_qa"
  });
  assert.equal(offline.kind, "PRELOAD_QA");
  assert.equal(offline.candidate.target_id, "qa_offline");

  const hallucination = qaRouter.evaluateQuestion(
    "¿Puede la IA inventar una diapositiva en vivo?",
    { role: "mic_qa" }
  );
  assert.equal(hallucination.kind, "PRELOAD_QA");
  assert.equal(hallucination.candidate.target_id, "qa_hallucination");
});

test("QaRouter and RouterEngine enforce strict role isolation (R-AU-01..R-AU-03)", async () => {
  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);
  const qaRouter = new QaRouter(manifest, whitelist);
  const engine = new RouterEngine(manifest, whitelist, { now: () => 0 });

  assert.throws(
    () => qaRouter.evaluateQuestion("¿Funciona sin internet?", { role: "mic_presenter" }),
    /Role isolation violation/
  );
  assert.throws(
    () => engine.evaluateLexical("veamos los números", { role: "mic_qa" }),
    /Role isolation violation/
  );
  await assert.rejects(
    () =>
      engine.evaluateSemantic(
        {
          async decide() {
            return { decision: "HOLD" };
          }
        },
        ["veamos los números"],
        { role: "mic_qa" }
      ),
    /Role isolation violation/
  );
});

test("off-inventory questions produce zero public change and return HUD suggestion or approved fallback card (R-CI-04)", () => {
  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);
  const qaRouter = new QaRouter(manifest, whitelist);

  const offInventory = qaRouter.evaluateQuestion("¿Cuánto cuesta la licencia empresarial anual?");
  assert.equal(offInventory.kind, "OFF_INVENTORY");
  assert.equal(offInventory.publicScreenChange, false);
  assert.equal(offInventory.resolution, "HUD_SUGGESTION");
  assert.match(offInventory.hudSuggestion, /Off-inventory question/);

  // Manifest with an approved fallback card in qa_bank returns FALLBACK_CARD candidate.
  const manifestWithFallback = loadExampleManifest();
  manifestWithFallback.qa_bank.push({
    qa_id: "qa_fallback",
    question_patterns: ["pregunta general fuera de agenda"],
    card_payload: {
      title: "Conversación post-charla",
      key_fact: "Podemos revisar este punto al cierre de la sesión"
    }
  });
  const fallbackRouter = new QaRouter(manifestWithFallback, createWhitelist(manifestWithFallback));
  const fallbackResult = fallbackRouter.evaluateQuestion("¿Tienen roadmap de integración con ERP?");
  assert.equal(fallbackResult.kind, "OFF_INVENTORY");
  assert.equal(fallbackResult.publicScreenChange, false);
  assert.equal(fallbackResult.resolution, "FALLBACK_CARD");
  assert.deepEqual(fallbackResult.fallbackCandidate, {
    action: "SHOW_QA_CARD",
    target_id: "qa_fallback",
    confidence: 0,
    source: "fallback_card"
  });
});

test("QaRouter optional semantic seam validates whitelist and fails safe on errors/timeouts", async () => {
  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);
  const qaRouter = new QaRouter(manifest, whitelist, { semanticTimeoutMs: 15 });

  const matchingSemantic: QaSemanticMatcher = {
    async match() {
      return { decision: "MATCH_QA", qa_id: "qa_offline", confidence: 0.84 };
    }
  };
  const matched = await qaRouter.evaluateQuestionAsync(
    "Si se cae el WiFi del auditorio, ¿seguimos presentando?",
    { semanticMatcher: matchingSemantic }
  );
  assert.equal(matched.kind, "PRELOAD_QA");
  assert.equal(matched.candidate.target_id, "qa_offline");
  assert.equal(matched.candidate.source, "semantic");

  // Non-whitelisted qa_id from semantic matcher is rejected back to OFF_INVENTORY.
  const rogueSemantic: QaSemanticMatcher = {
    async match() {
      return { decision: "MATCH_QA", qa_id: "qa_invented", confidence: 0.99 };
    }
  };
  const rejected = await qaRouter.evaluateQuestionAsync("¿Soporta hologramas 8K?", {
    semanticMatcher: rogueSemantic
  });
  assert.equal(rejected.kind, "OFF_INVENTORY");
  assert.equal(rejected.publicScreenChange, false);

  // Timeout / error fails safe to OFF_INVENTORY.
  const hangingSemantic: QaSemanticMatcher = {
    match() {
      return new Promise(() => {});
    }
  };
  const timedOut = await qaRouter.evaluateQuestionAsync("¿Cuál es el precio?", {
    semanticMatcher: hangingSemantic
  });
  assert.equal(timedOut.kind, "OFF_INVENTORY");
});

test("without mic_qa, manual HUD selection remains the sole Q&A path (R-AU-03)", () => {
  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);
  const qaRouter = new QaRouter(manifest, whitelist, { micQaAvailable: false });

  assert.deepEqual(qaRouter.evaluateQuestion("¿Funciona sin internet?"), {
    kind: "MANUAL_ONLY",
    reason: "MIC_QA_UNAVAILABLE"
  });

  assert.deepEqual(qaRouter.selectManualQaCard("qa_latency"), {
    accepted: true,
    event: {
      type: "SHOW_QA_CARD",
      target_id: "qa_latency",
      transition_ms: 220
    }
  });
  assert.deepEqual(qaRouter.selectManualQaCard("qa_unknown"), {
    accepted: false,
    reason: "NOT_WHITELISTED"
  });
});

test("QaRouter deduplicates streaming PTT partials per segment_id", () => {
  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);
  const qaRouter = new QaRouter(manifest, whitelist);

  const first = qaRouter.evaluateTranscript({
    type: "TRANSCRIPT_UPDATE",
    segment_id: "qa_seg_01",
    text: "¿Funciona sin internet?",
    is_final: false,
    language: "es"
  });
  assert.equal(first.kind, "PRELOAD_QA");

  assert.deepEqual(
    qaRouter.evaluateTranscript({
      type: "TRANSCRIPT_UPDATE",
      segment_id: "qa_seg_01",
      text: "funciona sin internet",
      is_final: false,
      language: "es"
    }),
    { kind: "HOLD_QA", reason: "DUPLICATE_PARTIAL" }
  );
  assert.deepEqual(
    qaRouter.evaluateTranscript({
      type: "TRANSCRIPT_UPDATE",
      segment_id: "qa_seg_01",
      text: "¿Funciona sin internet en sala?",
      is_final: true,
      language: "es"
    }),
    { kind: "HOLD_QA", reason: "SEGMENT_ALREADY_TRIGGERED" }
  );
});
