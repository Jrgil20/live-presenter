import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  AssemblyAiAsrProvider,
  DeepgramAsrProvider,
  RouterEngine,
  createWhitelist
} from "../src/index.js";
import type {
  ActiveStateSyncEvent,
  AsrSocket,
  AsrSocketFactory,
  Manifest,
  RouterProvider
} from "../src/index.js";

function loadExampleManifest(): Manifest {
  const url = new URL("../../../examples/manifest.example.json", import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as Manifest;
}

function syncEvent(
  stateVersion: number,
  activeNodeId: string,
  activeStepIndex: number,
  extra: Partial<Pick<ActiveStateSyncEvent, "pinned" | "active_qa_id" | "undo_node_id">> = {}
): ActiveStateSyncEvent {
  return {
    type: "ACTIVE_STATE_SYNC",
    state_version: stateVersion,
    active_node_id: activeNodeId,
    active_step_index: activeStepIndex,
    pinned: extra.pinned ?? false,
    ...(extra.active_qa_id === undefined ? {} : { active_qa_id: extra.active_qa_id }),
    ...(extra.undo_node_id === undefined ? {} : { undo_node_id: extra.undo_node_id })
  };
}

class FakeSocket implements AsrSocket {
  private readonly listeners = new Map<string, Set<(event: unknown) => void>>();

  send(): void {}

  close(): void {
    this.emit("close", { code: 1000 });
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    const set = this.listeners.get(type) ?? new Set<(event: unknown) => void>();
    set.add(listener);
    this.listeners.set(type, set);
  }

  emit(type: string, event: unknown): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      listener(event);
    }
  }

  emitJson(payload: unknown): void {
    this.emit("message", { data: JSON.stringify(payload) });
  }
}

test("ASR degraded status puts RouterEngine in safe-hold while keeping UNDO and manual controls active (R-AU-07, R-RT-10)", async () => {
  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);
  const engine = new RouterEngine(manifest, whitelist, { now: () => 0 });
  engine.applyActiveStateSync(syncEvent(1, "node_arch", 0), 0);

  let currentSocket = new FakeSocket();
  const factory: AsrSocketFactory = () => {
    currentSocket = new FakeSocket();
    return currentSocket;
  };
  const asr = new AssemblyAiAsrProvider({ apiKey: "test-key", socketFactory: factory });
  const unbind = engine.bindAsrProvider(asr);

  const start1 = asr.start({
    domainContext: manifest.meta.domain_context,
    glossaryBias: manifest.meta.glossary_bias,
    languageHint: "auto"
  });
  currentSocket.emitJson({ type: "Begin", id: "s1" });
  await start1;
  assert.equal(engine.isInSafeHold(), false);
  assert.equal(engine.evaluateLexical("veamos los números", { atMs: 100 }).kind, "PRELOAD");

  // Mid-stream ASR error triggers degraded -> safe-hold.
  currentSocket.emitJson({ type: "Error", error_code: 4029, error: "rate limited" });
  assert.equal(engine.isInSafeHold(), true);
  assert.equal(engine.getState().asrState, "degraded");
  assert.match(engine.getState().safeHoldReason ?? "", /4029/);

  // Automatic lexical and semantic candidates are suppressed.
  assert.deepEqual(engine.evaluateLexical("veamos los números", { atMs: 200 }), {
    kind: "HOLD",
    lane: "lexical",
    reason: "ASR_SAFE_HOLD"
  });
  let semanticCalled = false;
  const provider: RouterProvider = {
    async decide() {
      semanticCalled = true;
      return { decision: "ADVANCE_NODE", target_id: "node_metrics", confidence: 0.9 };
    }
  };
  assert.deepEqual(await engine.evaluateSemantic(provider, ["veamos las métricas"], { atMs: 200 }), {
    kind: "HOLD",
    lane: "semantic",
    reason: "ASR_SAFE_HOLD"
  });
  assert.equal(semanticCalled, false);

  // Explicit UNDO, manual overrides and ACTIVE_STATE_SYNC remain available.
  assert.deepEqual(engine.evaluateLexical("volver atrás", { atMs: 250 }), {
    kind: "UNDO",
    lane: "lexical",
    phrase: "volver atrás",
    reverted_node_id: "node_arch"
  });
  assert.deepEqual(engine.applyManualOverride({ type: "FORCE_GOTO", target_id: "node_metrics" }, 300), {
    accepted: true,
    action: "FORCE_GOTO",
    event: { type: "GOTO_NODE", target_id: "node_metrics", transition_ms: 450 }
  });
  assert.deepEqual(engine.applyManualOverride({ type: "FORCE_GOTO", target_id: "node_fake" }, 300), {
    accepted: false,
    reason: "NOT_WHITELISTED"
  });
  assert.deepEqual(engine.applyActiveStateSync(syncEvent(2, "node_metrics", 0), 300), {
    accepted: true,
    stateVersion: 2
  });

  // Reconnecting (`connecting`) keeps safe-hold until `listening` is confirmed.
  const start2 = asr.start({
    domainContext: manifest.meta.domain_context,
    glossaryBias: manifest.meta.glossary_bias,
    languageHint: "auto"
  });
  assert.equal(engine.isInSafeHold(), true);
  assert.equal(engine.getState().asrState, "connecting");
  currentSocket.emitJson({ type: "Begin", id: "s2" });
  await start2;
  assert.equal(engine.isInSafeHold(), false);
  assert.equal(engine.getState().asrState, "listening");

  // Automatic routing works again after cooldown elapses, while UNDO blacklist on node_arch still holds.
  assert.deepEqual(engine.evaluateLexical("pasemos a la arquitectura", { atMs: 2_000 }), {
    kind: "HOLD",
    lane: "lexical",
    reason: "UNDO_BLACKLIST"
  });
  assert.equal(engine.evaluateLexical("el problema", { atMs: 2_000 }).kind, "PRELOAD");
  unbind();
  await asr.stop();
});

test("safe-hold recovery preserves active cooldown, UNDO blacklist and pin state", async () => {
  const manifest = loadExampleManifest();
  const whitelist = createWhitelist(manifest);
  const engine = new RouterEngine(manifest, whitelist, { now: () => 0 });
  engine.applyActiveStateSync(syncEvent(1, "node_metrics", 0), 0);

  let socket = new FakeSocket();
  const asr = new DeepgramAsrProvider({
    apiKey: "dg-key",
    socketFactory: () => {
      socket = new FakeSocket();
      return socket;
    }
  });
  const unbind = engine.bindAsrProvider(asr);

  const start1 = asr.start({
    domainContext: manifest.meta.domain_context,
    glossaryBias: manifest.meta.glossary_bias,
    languageHint: "auto"
  });
  socket.emit("open", {});
  await start1;

  // Trigger UNDO blacklist on node_metrics and transition cooldown at t = 1_000.
  engine.applyActiveStateSync(
    syncEvent(2, "node_arch", 0, { undo_node_id: "node_metrics" }),
    1_000
  );
  // Degrade ASR at t = 1_200.
  socket.emitJson({ type: "Error", description: "upstream timeout" });
  assert.equal(engine.isInSafeHold(), true);

  // Recover ASR at t = 1_500.
  const start2 = asr.start({
    domainContext: manifest.meta.domain_context,
    glossaryBias: manifest.meta.glossary_bias,
    languageHint: "auto"
  });
  socket.emit("open", {});
  await start2;
  assert.equal(engine.isInSafeHold(), false);

  // Cooldown (until 2_200) still holds for another node.
  assert.deepEqual(engine.evaluateLexical("el problema", { atMs: 2_000 }), {
    kind: "HOLD",
    lane: "lexical",
    reason: "COOLDOWN"
  });
  // UNDO blacklist (until 10_000) still blocks node_metrics even after cooldown expires.
  assert.deepEqual(engine.evaluateLexical("veamos los números", { atMs: 3_000 }), {
    kind: "HOLD",
    lane: "lexical",
    reason: "UNDO_BLACKLIST"
  });

  // Pin applied while degraded stays active after recovery.
  engine.handleAsrStatus({ state: "degraded", reason: "disconnect" });
  assert.deepEqual(engine.applyManualOverride({ type: "PIN_NODE", target_id: "node_arch" }, 3_500), {
    accepted: true,
    action: "PIN_NODE",
    target_id: "node_arch"
  });
  engine.handleAsrStatus({ state: "listening" });
  assert.deepEqual(engine.evaluateLexical("el problema", { atMs: 12_000 }), {
    kind: "HOLD",
    lane: "lexical",
    reason: "PINNED"
  });

  unbind();
  await asr.stop();
});
