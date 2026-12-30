import { hasOrigin, isOpenAiUrl, readEnv } from "../env.js";
import type {
  QaSemanticMatchDecision,
  QaSemanticMatcher,
  QaSemanticMatcherContext
} from "./qa-router.js";
import {
  buildQaSemanticSystemPrompt,
  buildQaSemanticUserPrompt,
  buildSemanticRouterSystemPrompt,
  buildSemanticRouterUserPrompt
} from "./router-prompts.js";
import {
  parseRouterProviderDecision,
  type RouterProvider,
  type RouterProviderCallOptions,
  type RouterProviderContext,
  type RouterProviderDecision
} from "./router-provider.js";

export const DEFAULT_ANTHROPIC_ENDPOINT = "https://api.anthropic.com/v1/messages";
export const DEFAULT_ANTHROPIC_MODEL = "claude-haiku-4-20250514";
export const DEFAULT_OPENAI_BASE_URL = "https://api.openai.com/v1";
export const DEFAULT_OPENAI_MODEL = "gpt-4o-mini";
/** Official Gemini API OpenAI-compatibility endpoint (verified 2026-12-16). */
export const DEFAULT_GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai";
/** Model identifier shown in the official Gemini OpenAI-compatibility example (verified 2026-12-16). */
export const DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen";
export const DEFAULT_ROUTER_MAX_TOKENS = 256;
export const DEFAULT_MIN_REVEAL_STEP_CONFIDENCE = 0.62;
export const DEFAULT_MIN_ADVANCE_NODE_CONFIDENCE = 0.78;
export const DEFAULT_MIN_QA_MATCH_CONFIDENCE = 0.75;

export interface JsonCompletionRequest {
  readonly systemPrompt: string;
  readonly userPrompt: string;
  readonly maxTokens: number;
  readonly signal?: AbortSignal;
}

/** Provider-agnostic JSON text completion transport for cloud APIs or local SLMs. */
export interface JsonCompletionTransport {
  completeJson(request: JsonCompletionRequest): Promise<string>;
}

export type FetchLike = (
  input: string | URL,
  init?: RequestInit
) => Promise<{
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
  text(): Promise<string>;
}>;

export interface AnthropicTransportOptions {
  readonly apiKey: string;
  readonly model?: string;
  readonly endpointUrl?: string;
  readonly anthropicVersion?: string;
  readonly fetchFn?: FetchLike;
}

export interface OpenAiCompatibleTransportOptions {
  /** Required when targeting default OpenAI; optional for custom RunPod/vLLM/local endpoints. */
  readonly apiKey?: string;
  readonly model?: string;
  readonly baseUrl?: string;
  /** Send `response_format: { type: "json_object" }` (default true). Set false for vLLM/SLM servers that reject it. */
  readonly useJsonResponseFormat?: boolean;
  readonly fetchFn?: FetchLike;
}

export interface CloudSemanticRouterOptions {
  readonly maxTokens?: number;
  /** Tunable §8.3 classifier confidence floor for REVEAL_STEP (not pure cosine). */
  readonly minRevealStepConfidence?: number;
  /** Tunable §8.3 classifier confidence floor for ADVANCE_NODE (not pure cosine). */
  readonly minAdvanceNodeConfidence?: number;
}

export interface CloudQaMatcherOptions {
  readonly maxTokens?: number;
  readonly minMatchConfidence?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted === true) {
    return true;
  }
  return error instanceof Error && error.name === "AbortError";
}

function extractFirstBalancedJsonObject(text: string): string | undefined {
  const start = text.indexOf("{");
  if (start === -1) {
    return undefined;
  }
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < text.length; index += 1) {
    const ch = text[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === "\"") {
        inString = false;
      }
      continue;
    }
    if (ch === "\"") {
      inString = true;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return text.slice(start, index + 1);
      }
    }
  }
  return undefined;
}

/**
 * Extracts a JSON value from direct JSON, Markdown-fenced JSON, or reasoning-model
 * output containing `<think>...</think>` blocks. Returns `null` on malformed text
 * so callers fail safe to `HOLD`/`OFF_INVENTORY`.
 */
export function extractJsonPayload(rawText: string): unknown {
  const cleaned = rawText.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  if (cleaned.length === 0) {
    return null;
  }
  const fenceMatch = /```(?:json)?\s*([\s\S]*?)\s*```/i.exec(cleaned);
  const candidate = fenceMatch?.[1]?.trim() ?? cleaned;
  try {
    return JSON.parse(candidate) as unknown;
  } catch {
    const balanced = extractFirstBalancedJsonObject(candidate);
    if (balanced === undefined) {
      return null;
    }
    try {
      return JSON.parse(balanced) as unknown;
    } catch {
      return null;
    }
  }
}

/**
 * Anthropic Messages API JSON transport (`/v1/messages`) with explicit
 * `max_tokens`, `temperature: 0`, and `AbortSignal` support.
 */
export class AnthropicJsonTransport implements JsonCompletionTransport {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly endpointUrl: string;
  private readonly anthropicVersion: string;
  private readonly fetchFn: FetchLike;

  constructor(options: AnthropicTransportOptions) {
    if (options.apiKey.trim().length === 0) {
      throw new Error("Anthropic apiKey must not be empty");
    }
    this.apiKey = options.apiKey;
    this.model = options.model ?? DEFAULT_ANTHROPIC_MODEL;
    this.endpointUrl = options.endpointUrl ?? DEFAULT_ANTHROPIC_ENDPOINT;
    this.anthropicVersion = options.anthropicVersion ?? "2023-06-01";
    this.fetchFn = options.fetchFn ?? (globalThis.fetch as unknown as FetchLike);
  }

  async completeJson(request: JsonCompletionRequest): Promise<string> {
    const response = await this.fetchFn(this.endpointUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": this.anthropicVersion
      },
      body: JSON.stringify({
        model: this.model,
        max_tokens: request.maxTokens,
        temperature: 0,
        system: request.systemPrompt,
        messages: [{ role: "user", content: request.userPrompt }]
      }),
      ...(request.signal === undefined ? {} : { signal: request.signal })
    });

    if (!response.ok) {
      throw new Error(`Anthropic HTTP ${response.status}`);
    }

    const payload = await response.json();
    if (!isRecord(payload) || !Array.isArray(payload.content)) {
      throw new Error("Anthropic response missing content blocks");
    }
    for (const block of payload.content) {
      if (isRecord(block) && block.type === "text" && typeof block.text === "string") {
        return block.text;
      }
    }
    throw new Error("Anthropic response missing text content");
  }
}

/**
 * OpenAI-compatible Chat Completions JSON transport (`/chat/completions`).
 * Works with OpenAI, Groq, Together, Gemini OpenAI-compat, RunPod Pods/Serverless,
 * or local Ollama/vLLM.
 */
export class OpenAiCompatibleJsonTransport implements JsonCompletionTransport {
  private readonly apiKey: string | undefined;
  private readonly model: string;
  private readonly endpointUrl: string;
  private readonly useJsonResponseFormat: boolean;
  private readonly fetchFn: FetchLike;

  constructor(options: OpenAiCompatibleTransportOptions) {
    const baseUrl = (options.baseUrl ?? DEFAULT_OPENAI_BASE_URL).trim().replace(/\/+$/, "");
    if (baseUrl.length === 0) {
      throw new Error("OpenAI-compatible baseUrl must not be empty");
    }
    const trimmedKey = options.apiKey?.trim();
    const isDefaultOpenAi = baseUrl === DEFAULT_OPENAI_BASE_URL;
    if (isDefaultOpenAi && (!trimmedKey || trimmedKey.length === 0)) {
      throw new Error("OpenAI-compatible apiKey must not be empty");
    }
    this.apiKey = trimmedKey && trimmedKey.length > 0 ? trimmedKey : undefined;
    this.model = options.model ?? DEFAULT_OPENAI_MODEL;
    this.endpointUrl = `${baseUrl}/chat/completions`;
    this.useJsonResponseFormat = options.useJsonResponseFormat ?? true;
    this.fetchFn = options.fetchFn ?? (globalThis.fetch as unknown as FetchLike);
  }

  async completeJson(request: JsonCompletionRequest): Promise<string> {
    const headers: Record<string, string> = {
      "content-type": "application/json"
    };
    if (this.apiKey !== undefined) {
      headers.authorization = `Bearer ${this.apiKey}`;
    }
    const response = await this.fetchFn(this.endpointUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: this.model,
        max_tokens: request.maxTokens,
        temperature: 0,
        ...(this.useJsonResponseFormat ? { response_format: { type: "json_object" } } : {}),
        messages: [
          { role: "system", content: request.systemPrompt },
          { role: "user", content: request.userPrompt }
        ]
      }),
      ...(request.signal === undefined ? {} : { signal: request.signal })
    });

    if (!response.ok) {
      throw new Error(`OpenAI-compatible HTTP ${response.status}`);
    }

    const payload = await response.json();
    if (!isRecord(payload) || !Array.isArray(payload.choices)) {
      throw new Error("OpenAI-compatible response missing choices");
    }
    const first = payload.choices[0];
    if (!isRecord(first) || !isRecord(first.message) || typeof first.message.content !== "string") {
      throw new Error("OpenAI-compatible response missing message content");
    }
    return first.message.content;
  }
}

/**
 * Cloud/SLM `RouterProvider` implementation with strict JSON validation,
 * tunable §8.3 confidence calibration floors, and fail-safe `HOLD` on errors
 * (`R-RT-02`, `R-RT-08`, `R-RT-10`).
 */
export class CloudSemanticRouterProvider implements RouterProvider {
  private readonly maxTokens: number;
  private readonly minRevealStepConfidence: number;
  private readonly minAdvanceNodeConfidence: number;

  constructor(
    private readonly transport: JsonCompletionTransport,
    options: CloudSemanticRouterOptions = {}
  ) {
    this.maxTokens = options.maxTokens ?? DEFAULT_ROUTER_MAX_TOKENS;
    this.minRevealStepConfidence =
      options.minRevealStepConfidence ?? DEFAULT_MIN_REVEAL_STEP_CONFIDENCE;
    this.minAdvanceNodeConfidence =
      options.minAdvanceNodeConfidence ?? DEFAULT_MIN_ADVANCE_NODE_CONFIDENCE;
  }

  async decide(
    context: RouterProviderContext,
    options: RouterProviderCallOptions = {}
  ): Promise<RouterProviderDecision> {
    let rawText: string;
    try {
      rawText = await this.transport.completeJson({
        systemPrompt: buildSemanticRouterSystemPrompt(),
        userPrompt: buildSemanticRouterUserPrompt(context),
        maxTokens: this.maxTokens,
        ...(options.signal === undefined ? {} : { signal: options.signal })
      });
    } catch (error) {
      if (isAbortError(error, options.signal)) {
        throw error;
      }
      return { decision: "HOLD", reason: "PROVIDER_ERROR" };
    }

    const parsed = parseRouterProviderDecision(extractJsonPayload(rawText));
    if (parsed === null) {
      return { decision: "HOLD", reason: "INVALID_MODEL_JSON" };
    }

    if (parsed.decision === "ADVANCE_NODE") {
      if (context.activeNodeId !== undefined && parsed.target_id === context.activeNodeId) {
        return { decision: "HOLD", reason: "ALREADY_ACTIVE_NODE" };
      }
      if (parsed.confidence < this.minAdvanceNodeConfidence) {
        return { decision: "HOLD", reason: "BELOW_CONFIDENCE_FLOOR" };
      }
      return parsed;
    }

    if (parsed.decision === "REVEAL_STEP") {
      if (parsed.confidence < this.minRevealStepConfidence) {
        return { decision: "HOLD", reason: "BELOW_CONFIDENCE_FLOOR" };
      }
      return parsed;
    }

    return parsed;
  }
}

function parseQaSemanticDecision(raw: unknown): QaSemanticMatchDecision | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (raw.decision === "MATCH_QA") {
    if (
      typeof raw.qa_id !== "string" ||
      raw.qa_id.length === 0 ||
      typeof raw.confidence !== "number" ||
      !Number.isFinite(raw.confidence) ||
      raw.confidence < 0 ||
      raw.confidence > 1
    ) {
      return null;
    }
    return { decision: "MATCH_QA", qa_id: raw.qa_id, confidence: raw.confidence };
  }
  if (raw.decision === "OFF_INVENTORY") {
    if (raw.reason !== undefined && typeof raw.reason !== "string") {
      return null;
    }
    return {
      decision: "OFF_INVENTORY",
      ...(raw.reason === undefined ? {} : { reason: raw.reason })
    };
  }
  return null;
}

/**
 * Optional semantic matcher for `QaRouter.evaluateQuestionAsync` (`R-CI-04`).
 * Fails safe to `OFF_INVENTORY` on transport or parsing errors.
 */
export class CloudQaSemanticMatcher implements QaSemanticMatcher {
  private readonly maxTokens: number;
  private readonly minMatchConfidence: number;

  constructor(
    private readonly transport: JsonCompletionTransport,
    options: CloudQaMatcherOptions = {}
  ) {
    this.maxTokens = options.maxTokens ?? DEFAULT_ROUTER_MAX_TOKENS;
    this.minMatchConfidence = options.minMatchConfidence ?? DEFAULT_MIN_QA_MATCH_CONFIDENCE;
  }

  async match(
    context: QaSemanticMatcherContext,
    options: { readonly signal?: AbortSignal } = {}
  ): Promise<QaSemanticMatchDecision> {
    let rawText: string;
    try {
      rawText = await this.transport.completeJson({
        systemPrompt: buildQaSemanticSystemPrompt(),
        userPrompt: buildQaSemanticUserPrompt(context),
        maxTokens: this.maxTokens,
        ...(options.signal === undefined ? {} : { signal: options.signal })
      });
    } catch (error) {
      if (isAbortError(error, options.signal)) {
        throw error;
      }
      return { decision: "OFF_INVENTORY", reason: "PROVIDER_ERROR" };
    }

    const parsed = parseQaSemanticDecision(extractJsonPayload(rawText));
    if (parsed === null) {
      return { decision: "OFF_INVENTORY", reason: "INVALID_MODEL_JSON" };
    }
    if (parsed.decision === "MATCH_QA" && parsed.confidence < this.minMatchConfidence) {
      return { decision: "OFF_INVENTORY", reason: "BELOW_CONFIDENCE_FLOOR" };
    }
    return parsed;
  }
}

/**
 * Builds the semantic router transport from the environment, or returns
 * `undefined` when no router is configured. Each key only goes to its own provider:
 *
 * - No `ROUTER_PROVIDER`: only `ANTHROPIC_API_KEY`, then `OPENAI_API_KEY`, enable
 *   the router, and only at that provider's own URL. Any other `ROUTER_BASE_URL`
 *   needs an explicit `ROUTER_PROVIDER`.
 * - `openai` / `openai-compatible`: `ROUTER_API_KEY`, or `OPENAI_API_KEY` when the
 *   URL is OpenAI's. Other URLs get `ROUTER_API_KEY` or no key.
 * - `runpod` / `vllm`: `ROUTER_API_KEY`, then `RUNPOD_API_KEY`, never an OpenAI URL.
 * - `anthropic` / `gemini`: their own key, also at an explicit `ROUTER_BASE_URL`.
 */
export function createJsonTransportFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  fetchFn?: FetchLike
): JsonCompletionTransport | undefined {
  const explicitProvider = readEnv(env, "ROUTER_PROVIDER")?.toLowerCase();
  const baseUrl = readEnv(env, "ROUTER_BASE_URL");
  const model = readEnv(env, "ROUTER_MODEL");
  const useJsonResponseFormat = readEnv(env, "ROUTER_JSON_MODE")?.toLowerCase() !== "false";
  const provider = explicitProvider ?? resolveImplicitProvider(env, baseUrl);

  if (provider === undefined) {
    return undefined;
  }

  if (provider === "anthropic") {
    const apiKey = readEnv(env, "ANTHROPIC_API_KEY");
    if (!apiKey) {
      throw new Error("ANTHROPIC_API_KEY is required when ROUTER_PROVIDER=anthropic");
    }
    return new AnthropicJsonTransport({
      apiKey,
      ...(model ? { model } : {}),
      ...(baseUrl ? { endpointUrl: baseUrl } : {}),
      ...(fetchFn === undefined ? {} : { fetchFn })
    });
  }

  if (provider === "gemini" || provider === "google") {
    const apiKey = readEnv(env, "GEMINI_API_KEY", "GOOGLE_API_KEY");
    if (!apiKey) {
      throw new Error(
        "GEMINI_API_KEY or GOOGLE_API_KEY is required when ROUTER_PROVIDER=gemini"
      );
    }
    return new OpenAiCompatibleJsonTransport({
      apiKey,
      model: model ?? DEFAULT_GEMINI_MODEL,
      baseUrl: baseUrl ?? DEFAULT_GEMINI_BASE_URL,
      useJsonResponseFormat,
      ...(fetchFn === undefined ? {} : { fetchFn })
    });
  }

  let apiKey: string | undefined;
  if (provider === "runpod" || provider === "vllm") {
    if (!baseUrl) {
      throw new Error(`ROUTER_BASE_URL is required when ROUTER_PROVIDER=${provider}`);
    }
    if (isOpenAiUrl(baseUrl)) {
      throw new Error(`ROUTER_PROVIDER=${provider} cannot use an OpenAI ROUTER_BASE_URL`);
    }
    apiKey = readEnv(env, "ROUTER_API_KEY", "RUNPOD_API_KEY");
  } else if (provider === "openai" || provider === "openai-compatible") {
    const targetsOpenAi = isOpenAiUrl(baseUrl ?? DEFAULT_OPENAI_BASE_URL);
    // Without an explicit provider, ROUTER_API_KEY may belong to another service.
    const routerKey = explicitProvider === undefined ? undefined : readEnv(env, "ROUTER_API_KEY");
    apiKey = routerKey ?? (targetsOpenAi ? readEnv(env, "OPENAI_API_KEY") : undefined);
    if (!apiKey && targetsOpenAi) {
      throw new Error(
        `ROUTER_API_KEY or OPENAI_API_KEY is required when ROUTER_PROVIDER=${provider} uses OpenAI`
      );
    }
  } else {
    throw new Error(`Unsupported ROUTER_PROVIDER: ${provider}`);
  }

  return new OpenAiCompatibleJsonTransport({
    ...(apiKey ? { apiKey } : {}),
    ...(model ? { model } : {}),
    ...(baseUrl ? { baseUrl } : {}),
    useJsonResponseFormat,
    ...(fetchFn === undefined ? {} : { fetchFn })
  });
}

/** Picks a provider from its own key alone, refusing to pair that key with another service's URL. */
function resolveImplicitProvider(
  env: NodeJS.ProcessEnv,
  baseUrl: string | undefined
): "anthropic" | "openai" | undefined {
  const provider = readEnv(env, "ANTHROPIC_API_KEY")
    ? "anthropic"
    : readEnv(env, "OPENAI_API_KEY")
      ? "openai"
      : undefined;
  if (provider === undefined || baseUrl === undefined) {
    return provider;
  }
  const isOwnUrl =
    provider === "openai"
      ? isOpenAiUrl(baseUrl)
      : hasOrigin(baseUrl, new URL(DEFAULT_ANTHROPIC_ENDPOINT).origin);
  if (!isOwnUrl) {
    throw new Error(
      "ROUTER_PROVIDER is required when ROUTER_BASE_URL is not the default provider's own URL"
    );
  }
  return provider;
}

export function createCloudRouterProviderFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  fetchFn?: FetchLike,
  options?: CloudSemanticRouterOptions
): CloudSemanticRouterProvider | undefined {
  const transport = createJsonTransportFromEnv(env, fetchFn);
  return transport === undefined ? undefined : new CloudSemanticRouterProvider(transport, options);
}

export function createCloudQaMatcherFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  fetchFn?: FetchLike,
  options?: CloudQaMatcherOptions
): CloudQaSemanticMatcher | undefined {
  const transport = createJsonTransportFromEnv(env, fetchFn);
  return transport === undefined ? undefined : new CloudQaSemanticMatcher(transport, options);
}
