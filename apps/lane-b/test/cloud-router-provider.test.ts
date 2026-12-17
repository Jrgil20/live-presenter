import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  AnthropicJsonTransport,
  CloudQaSemanticMatcher,
  CloudSemanticRouterProvider,
  OpenAiCompatibleJsonTransport,
  QaRouter,
  RouterEngine,
  createCloudRouterProviderFromEnv,
  createWhitelist,
  extractJsonPayload
} from "../src/index.js";
import type { FetchLike, Manifest } from "../src/index.js";

function loadExampleManifest(): Manifest {
  const url = new URL("../../../examples/manifest.example.json", import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as Manifest;
}

test("extractJsonPayload parses direct and fenced JSON and rejects garbage", () => {
  assert.deepEqual(extractJsonPayload('{"decision":"HOLD"}'), { decision: "HOLD" });
  assert.deepEqual(extractJsonPayload('```json\n{"decision":"UNKNOWN"}\n```'), {
    decision: "UNKNOWN"
  });
  assert.equal(extractJsonPayload("not valid json"), null);
});

test("AnthropicJsonTransport + CloudSemanticRouterProvider sends valid request, enforces floors and integrates with RouterEngine", async () => {
  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);
  const engine = new RouterEngine(manifest, whitelist, { now: () => 0 });
  engine.applyActiveStateSync(
    {
      type: "ACTIVE_STATE_SYNC",
      state_version: 1,
      active_node_id: "node_arch",
      active_step_index: 1,
      pinned: false
    },
    0
  );

  let capturedUrl = "";
  let capturedHeaders: Record<string, string> = {};
  let capturedBody: Record<string, unknown> = {};
  let nextText = '{"decision":"ADVANCE_NODE","target_id":"node_metrics","confidence":0.86}';

  const fakeFetch: FetchLike = async (input, init) => {
    capturedUrl = String(input);
    capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
    capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    return {
      ok: true,
      status: 200,
      async json() {
        return { content: [{ type: "text", text: nextText }] };
      },
      async text() {
        return "";
      }
    };
  };

  const transport = new AnthropicJsonTransport({
    apiKey: "ant-test-key",
    model: "claude-haiku-4-20250514",
    fetchFn: fakeFetch
  });
  const provider = new CloudSemanticRouterProvider(transport);

  const result = await engine.evaluateSemantic(
    provider,
    ["revisemos las cifras de rendimiento y presupuesto de latencia"],
    { atMs: 0 }
  );

  assert.equal(capturedUrl, "https://api.anthropic.com/v1/messages");
  assert.equal(capturedHeaders["x-api-key"], "ant-test-key");
  assert.equal(capturedBody.model, "claude-haiku-4-20250514");
  assert.equal(capturedBody.max_tokens, 256);
  assert.equal(capturedBody.temperature, 0);
  assert.equal(result.kind, "PRELOAD");
  assert.equal(result.candidate.action, "GOTO_NODE");
  assert.equal(result.candidate.target_id, "node_metrics");

  // Confidence below ADVANCE_NODE floor (0.78) downgrades to HOLD.
  nextText = '{"decision":"ADVANCE_NODE","target_id":"node_metrics","confidence":0.71}';
  assert.deepEqual(await engine.evaluateSemantic(provider, ["quizás métricas"], { atMs: 0 }), {
    kind: "HOLD",
    lane: "semantic",
    reason: "BELOW_CONFIDENCE_FLOOR"
  });

  // Jumping to the already-active node downgrades to HOLD.
  nextText = '{"decision":"ADVANCE_NODE","target_id":"node_arch","confidence":0.95}';
  assert.deepEqual(await engine.evaluateSemantic(provider, ["arquitectura"], { atMs: 0 }), {
    kind: "HOLD",
    lane: "semantic",
    reason: "ALREADY_ACTIVE_NODE"
  });

  // Step reveal above 0.62 floor succeeds.
  nextText = '```json\n{"decision":"REVEAL_STEP","step_index":1,"confidence":0.66}\n```';
  const stepResult = await engine.evaluateSemantic(provider, ["veamos el código del router"], {
    atMs: 0
  });
  assert.equal(stepResult.kind, "PRELOAD");
  assert.equal(stepResult.candidate.action, "REVEAL_STEP");
  assert.equal(stepResult.candidate.step_index, 1);
});

test("OpenAiCompatibleJsonTransport fails safe to HOLD on HTTP/JSON errors and supports CloudQaSemanticMatcher", async () => {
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

  let status = 429;
  let content = '{"decision":"MATCH_QA","qa_id":"qa_offline","confidence":0.88}';
  let lastUrl = "";
  let lastAuth = "";

  const fakeFetch: FetchLike = async (input, init) => {
    lastUrl = String(input);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    lastAuth = headers.authorization ?? "";
    return {
      ok: status >= 200 && status < 300,
      status,
      async json() {
        return { choices: [{ message: { content } }] };
      },
      async text() {
        return "";
      }
    };
  };

  const transport = new OpenAiCompatibleJsonTransport({
    apiKey: "oa-test-key",
    baseUrl: "http://127.0.0.1:11434/v1/",
    model: "local-slm-mini",
    fetchFn: fakeFetch
  });
  const routerProvider = new CloudSemanticRouterProvider(transport);

  // HTTP 429 fails safe to HOLD.
  assert.deepEqual(await engine.evaluateSemantic(routerProvider, ["pasemos"], { atMs: 0 }), {
    kind: "HOLD",
    lane: "semantic",
    reason: "PROVIDER_ERROR"
  });
  assert.equal(lastUrl, "http://127.0.0.1:11434/v1/chat/completions");
  assert.equal(lastAuth, "Bearer oa-test-key");

  // Malformed JSON fails safe to HOLD.
  status = 200;
  content = "sorry I cannot decide";
  assert.deepEqual(await engine.evaluateSemantic(routerProvider, ["pasemos"], { atMs: 0 }), {
    kind: "HOLD",
    lane: "semantic",
    reason: "INVALID_MODEL_JSON"
  });

  // CloudQaSemanticMatcher works with QaRouter.evaluateQuestionAsync.
  content = '{"decision":"MATCH_QA","qa_id":"qa_offline","confidence":0.88}';
  const qaMatcher = new CloudQaSemanticMatcher(transport);
  const qaRouter = new QaRouter(manifest, whitelist);
  const qaRes = await qaRouter.evaluateQuestionAsync(
    "Si se cae el wifi del auditorio, ¿sigue andando?",
    { semanticMatcher: qaMatcher }
  );
  assert.equal(qaRes.kind, "PRELOAD_QA");
  assert.equal(qaRes.candidate.target_id, "qa_offline");
  assert.equal(qaRes.candidate.source, "semantic");
});

test("createCloudRouterProviderFromEnv resolves env config without hardcoding keys", () => {
  assert.equal(createCloudRouterProviderFromEnv({}), undefined);
  assert.ok(createCloudRouterProviderFromEnv({ ANTHROPIC_API_KEY: "test-a" }));
  assert.ok(createCloudRouterProviderFromEnv({ OPENAI_API_KEY: "test-o" }));
  assert.throws(
    () => createCloudRouterProviderFromEnv({ ROUTER_PROVIDER: "anthropic" }),
    /ANTHROPIC_API_KEY/
  );
  assert.throws(
    () => createCloudRouterProviderFromEnv({ ROUTER_PROVIDER: "unknown" }),
    /Unsupported ROUTER_PROVIDER/
  );
});

test("createCloudRouterProviderFromEnv configures Gemini via the official OpenAI-compatible endpoint", async () => {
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

  let capturedUrl = "";
  let capturedAuth = "";
  let capturedBody: Record<string, unknown> = {};
  const fakeFetch: FetchLike = async (input, init) => {
    capturedUrl = String(input);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    capturedAuth = headers.authorization ?? "";
    capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    return {
      ok: true,
      status: 200,
      async json() {
        return {
          choices: [
            {
              message: {
                content: JSON.stringify({
                  decision: "ADVANCE_NODE",
                  target_id: "node_metrics",
                  confidence: 0.86
                })
              }
            }
          ]
        };
      },
      async text() {
        return "";
      }
    };
  };

  const provider = createCloudRouterProviderFromEnv(
    { ROUTER_PROVIDER: "gemini", GEMINI_API_KEY: "gemini-test-key" },
    fakeFetch
  );
  if (provider === undefined) {
    throw new Error("Expected Gemini provider to be configured");
  }
  const result = await engine.evaluateSemantic(provider, ["revisemos cifras y latencia"], { atMs: 0 });
  assert.equal(capturedUrl, "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions");
  assert.equal(capturedAuth, "Bearer gemini-test-key");
  assert.equal(capturedBody.model, "gemini-4-hydrogen");
  assert.equal(capturedBody.temperature, 0);
  assert.equal(result.kind, "PRELOAD");
  assert.equal(result.candidate.action, "GOTO_NODE");
  assert.equal(result.candidate.target_id, "node_metrics");

  assert.ok(
    createCloudRouterProviderFromEnv({ ROUTER_PROVIDER: "google", GOOGLE_API_KEY: "google-test-key" })
  );
  assert.throws(
    () => createCloudRouterProviderFromEnv({ ROUTER_PROVIDER: "gemini" }),
    /GEMINI_API_KEY/
  );
  // Gemini is explicit-only so an ambient GOOGLE_API_KEY cannot silently reroute the router.
  assert.equal(createCloudRouterProviderFromEnv({ GEMINI_API_KEY: "gemini-test-key" }), undefined);
});
