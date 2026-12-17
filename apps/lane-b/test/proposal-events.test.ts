import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  SimulatedAsrProvider,
  createLaneBWsServer,
  createNodeAsrSocketFactory
} from "../src/index.js";
import type {
  ActiveStateSyncEvent,
  AnticipatingEvent,
  AsrSocket,
  Manifest,
  RouterProvider,
  WsEvent
} from "../src/index.js";

function loadExampleManifest(): Manifest {
  const url = new URL("../../../examples/manifest.example.json", import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as Manifest;
}

type StepProposal = AnticipatingEvent & { candidate_step_index: number };

const isStepProposal = (event: WsEvent): event is StepProposal =>
  event.type === "ANTICIPATING" && typeof event.candidate_step_index === "number";

function waitForEvent<T extends WsEvent>(
  socket: AsrSocket,
  predicate: (event: WsEvent) => event is T,
  timeoutMs = 2_000
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out waiting for WS event")), timeoutMs);
    socket.addEventListener("message", (raw) => {
      const data = (raw as { data?: unknown }).data;
      if (typeof data !== "string") {
        return;
      }
      const parsed = JSON.parse(data) as WsEvent;
      if (predicate(parsed)) {
        clearTimeout(timer);
        resolve(parsed);
      }
    });
  });
}

async function waitForCondition(predicate: () => boolean, label: string): Promise<void> {
  const deadline = Date.now() + 2_000;
  while (Date.now() < deadline) {
    if (predicate()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function connectSession(wsBaseUrl: string, query = ""): Promise<AsrSocket> {
  const socket = createNodeAsrSocketFactory()(`${wsBaseUrl}/ws/session${query}`, {
    headers: { Origin: "http://localhost:5173" }
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out connecting to /ws/session")), 2_000);
    socket.addEventListener("open", () => {
      clearTimeout(timer);
      resolve();
    });
  });
  return socket;
}

function sendJson(socket: AsrSocket, payload: unknown): void {
  socket.send(JSON.stringify(payload));
}

test("LaneBWsServer emits an ADR-0008 ANTICIPATING step proposal for 'siguiente punto'", async () => {
  const manifest = loadExampleManifest();
  const presenter = new SimulatedAsrProvider([
    { text: "siguiente punto", language: "es", partials: [] }
  ]);
  await presenter.start({
    domainContext: manifest.meta.domain_context,
    glossaryBias: manifest.meta.glossary_bias,
    languageHint: "auto"
  });
  const server = await createLaneBWsServer({
    manifest,
    presenterAsrProvider: presenter,
    now: () => 1_000
  });
  const socket = await connectSession(server.wsBaseUrl);
  try {
    const initialSync: ActiveStateSyncEvent = {
      type: "ACTIVE_STATE_SYNC",
      state_version: 1,
      active_node_id: "node_arch",
      active_step_index: 1,
      pinned: false
    };
    sendJson(socket, initialSync);
    await waitForCondition(
      () =>
        server.engine.getState().activeNodeId === "node_arch" &&
        server.engine.getState().activeStepIndex === 1,
      "ACTIVE_STATE_SYNC"
    );

    const proposalPromise = waitForEvent(socket, isStepProposal);
    presenter.pushAudioChunk(new Int16Array(1));
    const proposal = await proposalPromise;

    assert.deepEqual(proposal, {
      type: "ANTICIPATING",
      candidate_node_id: "node_arch",
      candidate_step_index: 1,
      confidence: 0.9
    });
    assert.equal(server.trace.size, 0);
  } finally {
    socket.close();
    await server.close();
    await presenter.stop();
  }
});

test("LaneBWsServer emits an ADR-0008 step proposal for the semantic lane", async () => {
  const manifest = loadExampleManifest();
  const presenter = new SimulatedAsrProvider([
    { text: "avanza un bloque mas en esta seccion", language: "es", partials: [] }
  ]);
  await presenter.start({
    domainContext: manifest.meta.domain_context,
    glossaryBias: manifest.meta.glossary_bias,
    languageHint: "auto"
  });
  const semanticProvider: RouterProvider = {
    async decide() {
      return { decision: "REVEAL_STEP", step_index: 1, confidence: 0.77 };
    }
  };
  const server = await createLaneBWsServer({
    manifest,
    presenterAsrProvider: presenter,
    semanticProvider,
    now: () => 1_000
  });
  const socket = await connectSession(server.wsBaseUrl);
  try {
    const initialSync: ActiveStateSyncEvent = {
      type: "ACTIVE_STATE_SYNC",
      state_version: 1,
      active_node_id: "node_arch",
      active_step_index: 1,
      pinned: false
    };
    sendJson(socket, initialSync);
    await waitForCondition(
      () => server.engine.getState().activeNodeId === "node_arch",
      "ACTIVE_STATE_SYNC"
    );

    const proposalPromise = waitForEvent(socket, isStepProposal);
    presenter.pushAudioChunk(new Int16Array(1));
    const proposal = await proposalPromise;

    assert.deepEqual(proposal, {
      type: "ANTICIPATING",
      candidate_node_id: "node_arch",
      candidate_step_index: 1,
      confidence: 0.77
    });
  } finally {
    socket.close();
    await server.close();
    await presenter.stop();
  }
});

test("LaneBWsServer holds without emitting ANTICIPATING on negated 'siguiente punto' or when all steps are visible", async () => {
  const manifest = loadExampleManifest();
  const presenter = new SimulatedAsrProvider([
    { text: "todavía no, siguiente punto", language: "es", partials: [] },
    { text: "siguiente punto", language: "es", partials: [] }
  ]);
  await presenter.start({
    domainContext: manifest.meta.domain_context,
    glossaryBias: manifest.meta.glossary_bias,
    languageHint: "auto"
  });
  const server = await createLaneBWsServer({
    manifest,
    presenterAsrProvider: presenter,
    now: () => 1_000
  });
  const socket = await connectSession(server.wsBaseUrl);
  try {
    const receivedAnticipating: WsEvent[] = [];
    socket.addEventListener("message", (raw) => {
      const data = (raw as { data?: unknown }).data;
      if (typeof data !== "string") {
        return;
      }
      const parsed = JSON.parse(data) as WsEvent;
      if (parsed.type === "ANTICIPATING") {
        receivedAnticipating.push(parsed);
      }
    });

    sendJson(socket, {
      type: "ACTIVE_STATE_SYNC",
      state_version: 1,
      active_node_id: "node_arch",
      active_step_index: 1,
      pinned: false
    } satisfies ActiveStateSyncEvent);
    await waitForCondition(
      () =>
        server.engine.getState().activeNodeId === "node_arch" &&
        server.engine.getState().activeStepIndex === 1,
      "first ACTIVE_STATE_SYNC"
    );

    const firstTranscript = waitForEvent(
      socket,
      (event): event is Extract<WsEvent, { type: "TRANSCRIPT_UPDATE" }> =>
        event.type === "TRANSCRIPT_UPDATE" && event.segment_id === "seg_001" && event.is_final
    );
    presenter.pushAudioChunk(new Int16Array(1));
    await firstTranscript;

    const archStepCount =
      manifest.nodes.find((node) => node.topic_id === "node_arch")?.steps.length ?? 0;
    sendJson(socket, {
      type: "ACTIVE_STATE_SYNC",
      state_version: 2,
      active_node_id: "node_arch",
      active_step_index: archStepCount,
      pinned: false
    } satisfies ActiveStateSyncEvent);
    await waitForCondition(
      () => server.engine.getState().activeStepIndex === archStepCount,
      "all-visible ACTIVE_STATE_SYNC"
    );

    const secondTranscript = waitForEvent(
      socket,
      (event): event is Extract<WsEvent, { type: "TRANSCRIPT_UPDATE" }> =>
        event.type === "TRANSCRIPT_UPDATE" && event.segment_id === "seg_002" && event.is_final
    );
    presenter.pushAudioChunk(new Int16Array(1));
    await secondTranscript;
    await new Promise((resolve) => setTimeout(resolve, 30));

    assert.deepEqual(receivedAnticipating, []);
  } finally {
    socket.close();
    await server.close();
    await presenter.stop();
  }
});

test("LaneBWsServer streams mic_qa transcripts without emitting ANTICIPATING card frames under ADR-0008", async () => {
  const manifest = loadExampleManifest();
  const presenter = new SimulatedAsrProvider([]);
  const qa = new SimulatedAsrProvider(
    [{ text: "Disculpa, ¿cuál es la latencia real del sistema?", language: "es", partials: [] }],
    { segmentIdPrefix: "qa" }
  );
  await presenter.start({
    domainContext: manifest.meta.domain_context,
    glossaryBias: manifest.meta.glossary_bias,
    languageHint: "auto"
  });
  await qa.start({
    domainContext: manifest.meta.domain_context,
    glossaryBias: manifest.meta.glossary_bias,
    languageHint: "auto"
  });
  const server = await createLaneBWsServer({
    manifest,
    presenterAsrProvider: presenter,
    qaAsrProvider: qa,
    now: () => 1_000
  });
  const socket = await connectSession(server.wsBaseUrl, "?role=mic_qa");
  try {
    const receivedAnticipating: WsEvent[] = [];
    socket.addEventListener("message", (raw) => {
      const data = (raw as { data?: unknown }).data;
      if (typeof data !== "string") {
        return;
      }
      const parsed = JSON.parse(data) as WsEvent;
      if (parsed.type === "ANTICIPATING") {
        receivedAnticipating.push(parsed);
      }
    });

    const qaTranscript = waitForEvent(
      socket,
      (event): event is Extract<WsEvent, { type: "TRANSCRIPT_UPDATE" }> =>
        event.type === "TRANSCRIPT_UPDATE" && event.segment_id === "qa_001" && event.is_final
    );
    qa.pushAudioChunk(new Int16Array(1));
    await qaTranscript;
    await new Promise((resolve) => setTimeout(resolve, 30));

    assert.deepEqual(receivedAnticipating, []);
  } finally {
    socket.close();
    await server.close();
    await presenter.stop();
    await qa.stop();
  }
});
