import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type {
  ActiveStateSyncEvent,
  Manifest,
  StateTransitionEvent,
  WsEvent
} from "@live-presenter/contracts";
import type { AsrSocket } from "../asr/streaming-transport.js";
import { SimulatedAsrProvider } from "../asr/simulated-asr-provider.js";
import { createLaneBWsServer } from "../server/lane-b-ws-server.js";
import { createNodeAsrSocketFactory } from "../server/node-asr-socket.js";

const DEFAULT_MANIFEST_PATH = fileURLToPath(
  new URL("../../../../examples/manifest.example.json", import.meta.url)
);

export interface I1VerificationCheck {
  readonly id: string;
  readonly passed: boolean;
  readonly observed: Record<string, unknown>;
}

export interface I1VerificationReport {
  readonly schema_version: 1;
  readonly generated_at: string;
  readonly contract_version: "0.3.0";
  readonly scope: "local-loopback-protocol-harness";
  readonly manifest: string;
  readonly evidence_note: string;
  readonly checks: readonly I1VerificationCheck[];
  readonly passed: boolean;
}

export interface RunI1VerificationOptions {
  readonly manifestPath?: string;
  readonly manifestLabel?: string;
  readonly generatedAt?: string;
}

function loadManifest(path: string): Manifest {
  return JSON.parse(readFileSync(path, "utf8")) as Manifest;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForCondition(
  condition: () => boolean,
  description: string,
  timeoutMs = 2_000
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (condition()) {
      return;
    }
    await sleep(5);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

async function waitForSessionEvent(
  received: readonly WsEvent[],
  startIndex: number,
  predicate: (event: WsEvent) => boolean,
  description: string,
  timeoutMs = 2_000
): Promise<WsEvent> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (let index = startIndex; index < received.length; index += 1) {
      const event = received[index];
      if (event !== undefined && predicate(event)) {
        return event;
      }
    }
    await sleep(5);
  }
  throw new Error(`Timed out waiting for ${description}`);
}

async function connectSession(url: string): Promise<{ socket: AsrSocket; received: WsEvent[] }> {
  const socket = createNodeAsrSocketFactory()(url, {
    headers: { Origin: "http://localhost:5173" }
  });
  const received: WsEvent[] = [];
  socket.addEventListener("message", (raw) => {
    const data = (raw as { data?: unknown }).data;
    if (typeof data !== "string") {
      return;
    }
    try {
      received.push(JSON.parse(data) as WsEvent);
    } catch {
      // Ignore malformed frames in this harness; the contract parser is covered separately.
    }
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out connecting to /ws/session")), 2_000);
    socket.addEventListener("open", () => {
      clearTimeout(timer);
      resolve();
    });
  });
  return { socket, received };
}

/**
 * Deterministic local loopback harness for the I1 protocol boundary:
 * HUD `ACTIVE_STATE_SYNC` -> Lane B router state, executed transition frames
 * -> `/trace` order, `HOLD` producing no public candidate or trace entry, and
 * UNDO immediate execution plus its 8-10 s node blacklist. It does not replace
 * browser/display rehearsal or human I3 sign-off.
 */
export async function runI1VerificationHarness(
  options: RunI1VerificationOptions = {}
): Promise<I1VerificationReport> {
  const manifestPath = options.manifestPath ?? DEFAULT_MANIFEST_PATH;
  const manifest = loadManifest(manifestPath);
  const presenter = new SimulatedAsrProvider([
    { text: "hoy no vamos a entrar en métricas de costos", language: "es", partials: [] },
    { text: "veamos los números", language: "es", partials: [] },
    { text: "volver atrás", language: "es", partials: [] },
    { text: "veamos los números", language: "es", partials: [] },
    { text: "veamos los números", language: "es", partials: [] }
  ]);
  await presenter.start({
    domainContext: manifest.meta.domain_context,
    glossaryBias: manifest.meta.glossary_bias,
    languageHint: "auto"
  });

  let now = 1_000_000;
  const server = await createLaneBWsServer({
    manifest,
    presenterAsrProvider: presenter,
    now: () => now
  });

  let socket: AsrSocket | undefined;
  try {
    const connected = await connectSession(`${server.wsBaseUrl}/ws/session`);
    socket = connected.socket;
    const { received } = connected;
    const send = (payload: unknown): void => {
      socket?.send(JSON.stringify(payload));
    };
    const emitUtterance = (): void => {
      presenter.pushAudioChunk(new Int16Array(1));
    };
    const readTrace = async (): Promise<StateTransitionEvent[]> => {
      const response = await fetch(`${server.baseUrl}/trace`);
      if (!response.ok) {
        throw new Error(`/trace returned HTTP ${response.status}`);
      }
      return JSON.parse(await response.text()) as StateTransitionEvent[];
    };

    const initialSync: ActiveStateSyncEvent = {
      type: "ACTIVE_STATE_SYNC",
      state_version: 1,
      active_node_id: "node_arch",
      active_step_index: 0,
      pinned: false
    };
    send(initialSync);
    await waitForCondition(
      () => server.engine.getState().activeNodeId === "node_arch",
      "initial ACTIVE_STATE_SYNC"
    );

    // HOLD utterance: valid transcript, no public candidate and no trace entry.
    let startIndex = received.length;
    emitUtterance();
    await waitForSessionEvent(
      received,
      startIndex,
      (event) =>
        event.type === "TRANSCRIPT_UPDATE" &&
        event.segment_id === "seg_001" &&
        event.is_final,
      "HOLD transcript"
    );
    await sleep(25);
    const holdEvents = received.slice(startIndex);
    const holdEventTypes = holdEvents.map((event) => event.type);
    const holdHadPublicEffect = holdEvents.some(
      (event) =>
        event.type === "ANTICIPATING" ||
        event.type === "GOTO_NODE" ||
        event.type === "REVEAL_STEP" ||
        event.type === "SHOW_QA_CARD"
    );
    const traceAfterHold = await readTrace();

    // Paraphrase trigger: Lane B preloads node_metrics privately.
    now = 1_000_500;
    startIndex = received.length;
    emitUtterance();
    const anticipatingEvent = await waitForSessionEvent(
      received,
      startIndex,
      (event) => event.type === "ANTICIPATING",
      "ANTICIPATING after presenter trigger"
    );

    // HUD confirms GOTO_NODE, REVEAL_STEP and SHOW_QA_CARD in order and syncs each state change.
    const transitions: StateTransitionEvent[] = [
      { type: "GOTO_NODE", target_id: "node_metrics", transition_ms: 450 },
      { type: "REVEAL_STEP", target_id: "node_metrics", step_index: 1, transition_ms: 450 },
      { type: "SHOW_QA_CARD", target_id: "qa_latency", transition_ms: 450 }
    ];
    const syncs: ActiveStateSyncEvent[] = [
      {
        type: "ACTIVE_STATE_SYNC",
        state_version: 2,
        active_node_id: "node_metrics",
        active_step_index: 1,
        pinned: false
      },
      {
        type: "ACTIVE_STATE_SYNC",
        state_version: 3,
        active_node_id: "node_metrics",
        active_step_index: 2,
        pinned: false
      },
      {
        type: "ACTIVE_STATE_SYNC",
        state_version: 4,
        active_node_id: "node_metrics",
        active_step_index: 2,
        active_qa_id: "qa_latency",
        pinned: false
      }
    ];
    for (let index = 0; index < transitions.length; index += 1) {
      send(transitions[index]);
      send(syncs[index]);
    }
    await waitForCondition(
      () =>
        server.trace.size === transitions.length &&
        server.engine.getState().activeNodeId === "node_metrics" &&
        server.engine.getState().activeQaId === "qa_latency",
      "confirmed HUD transitions and state syncs"
    );

    // Lexical UNDO executes immediately even while cooldown from the last transition is active.
    now = 1_000_500;
    const cooldownActiveAtUndo = server.engine.isInCooldown(now);
    startIndex = received.length;
    emitUtterance();
    const undoEvent = await waitForSessionEvent(
      received,
      startIndex,
      (event) => event.type === "UNDO_LAST_TRANSITION",
      "UNDO_LAST_TRANSITION from presenter"
    );

    // HUD applies the undo and reports the exact previous view plus undo_node_id.
    const undoSync: ActiveStateSyncEvent = {
      type: "ACTIVE_STATE_SYNC",
      state_version: 5,
      active_node_id: "node_arch",
      active_step_index: 1,
      pinned: false,
      undo_node_id: "node_metrics"
    };
    send(undoSync);
    await waitForCondition(
      () =>
        server.engine.getState().activeNodeId === "node_arch" &&
        server.engine.getState().undoNodeId === "node_metrics",
      "undo ACTIVE_STATE_SYNC"
    );
    const stateAfterUndo = server.engine.getState();

    // Inside the 8-10 s blacklist window, node_metrics cannot be preloaded.
    now = 1_005_000;
    const blacklistedAtFiveSeconds = server.engine.isBlacklisted("node_metrics", now);
    startIndex = received.length;
    emitUtterance();
    await waitForSessionEvent(
      received,
      startIndex,
      (event) =>
        event.type === "TRANSCRIPT_UPDATE" &&
        event.segment_id === "seg_004" &&
        event.is_final,
      "blacklisted transcript"
    );
    await sleep(25);
    const blacklistedEvents = received.slice(startIndex);
    const suppressedDuringBlacklist = !blacklistedEvents.some(
      (event) => event.type === "ANTICIPATING"
    );

    // After the blacklist expires, the same phrase preloads node_metrics again.
    now = 1_010_000;
    const blacklistedAfterExpiry = server.engine.isBlacklisted("node_metrics", now);
    startIndex = received.length;
    emitUtterance();
    const anticipatingAfterExpiry = await waitForSessionEvent(
      received,
      startIndex,
      (event) => event.type === "ANTICIPATING",
      "ANTICIPATING after UNDO blacklist expiry"
    );

    const finalTrace = await readTrace();
    const anticipatingNodeId =
      anticipatingEvent.type === "ANTICIPATING" && "candidate_node_id" in anticipatingEvent
        ? anticipatingEvent.candidate_node_id
        : null;
    const anticipatingAfterExpiryNodeId =
      anticipatingAfterExpiry.type === "ANTICIPATING" &&
      "candidate_node_id" in anticipatingAfterExpiry
        ? anticipatingAfterExpiry.candidate_node_id
        : null;
    const undoTargetId =
      undoEvent.type === "UNDO_LAST_TRANSITION" ? (undoEvent.target_id ?? null) : null;
    const traceMatches =
      JSON.stringify(finalTrace) === JSON.stringify(transitions) && finalTrace.length === 3;

    const checks: I1VerificationCheck[] = [
      {
        id: "hold_emits_no_candidate_or_trace",
        passed:
          !holdHadPublicEffect &&
          traceAfterHold.length === 0 &&
          holdEventTypes.length === 1 &&
          holdEventTypes[0] === "TRANSCRIPT_UPDATE",
        observed: {
          received_types: holdEventTypes,
          trace_after_hold: traceAfterHold
        }
      },
      {
        id: "state_sync_tracks_hud_and_trace_order_preserved",
        passed:
          anticipatingNodeId === "node_metrics" &&
          traceMatches &&
          stateAfterUndo.activeNodeId === "node_arch" &&
          stateAfterUndo.undoNodeId === "node_metrics",
        observed: {
          anticipating_node_id: anticipatingNodeId,
          trace: finalTrace,
          state_after_undo: {
            active_node_id: stateAfterUndo.activeNodeId ?? null,
            active_step_index: stateAfterUndo.activeStepIndex,
            undo_node_id: stateAfterUndo.undoNodeId ?? null
          }
        }
      },
      {
        id: "undo_executes_immediately_during_cooldown",
        passed: cooldownActiveAtUndo && undoTargetId === "node_metrics",
        observed: {
          cooldown_active_at_undo: cooldownActiveAtUndo,
          undo_event: undoEvent
        }
      },
      {
        id: "undo_blacklist_blocks_then_expires",
        passed:
          blacklistedAtFiveSeconds &&
          suppressedDuringBlacklist &&
          !blacklistedAfterExpiry &&
          anticipatingAfterExpiryNodeId === "node_metrics",
        observed: {
          blacklisted_at_five_seconds: blacklistedAtFiveSeconds,
          received_types_within_blacklist: blacklistedEvents.map((event) => event.type),
          blacklisted_after_expiry: blacklistedAfterExpiry,
          anticipating_after_expiry_node_id: anticipatingAfterExpiryNodeId
        }
      }
    ];

    return {
      schema_version: 1,
      generated_at: options.generatedAt ?? new Date().toISOString(),
      contract_version: "0.3.0",
      scope: "local-loopback-protocol-harness",
      manifest: options.manifestLabel ?? "examples/manifest.example.json",
      evidence_note:
        "Deterministic local loopback checks of contract 0.3.0 HUD sync frames, /trace order, HOLD abstention, UNDO execution and blacklist. No physical microphone, browser/display rehearsal, latency benchmark or human I3 pilot sign-off is claimed.",
      checks,
      passed: checks.every((check) => check.passed)
    };
  } finally {
    socket?.close();
    await server.close();
    await presenter.stop();
  }
}
