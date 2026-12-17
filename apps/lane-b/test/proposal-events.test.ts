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

type StepProposal = Extract<AnticipatingEvent, { candidate_action: "REVEAL_STEP" }>;
type CardProposal = Extract<AnticipatingEvent, { candidate_action: "SHOW_QA_CARD" }>;

const isStepProposal = (event: WsEvent): event is StepProposal =>
  event.type === "ANTICIPATING" &&
  "candidate_action" in event &&
  event.candidate_action === "REVEAL_STEP";

const isCardProposal = (event: WsEvent): event is CardProposal =>
  event.type === "ANTICIPATING" &&
  "candidate_action" in event &&
  event.candidate_action === "SHOW_QA_CARD";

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

test("LaneBWsServer emits an additive REVEAL_STEP ANTICIPATING proposal for 'siguiente punto'", async () => {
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
      candidate_action: "REVEAL_STEP",
      candidate_node_id: "node_arch",
      step_index: 1,
      confidence: 0.9
    });
    assert.equal(server.trace.size, 0);
  } finally {
    socket.close();
    await server.close();
    await presenter.stop();
  }
});

test("LaneBWsServer emits a REVEAL_STEP proposal for the semantic lane", async () => {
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
      candidate_action: "REVEAL_STEP",
      candidate_node_id: "node_arch",
      step_index: 1,
      confidence: 0.77
    });
  } finally {
    socket.close();
    await server.close();
    await presenter.stop();
  }
});

test("LaneBWsServer maps mic_qa question patterns to SHOW_QA_CARD proposals without presenter leakage", async () => {
  const manifest = loadExampleManifest();
  const question = "Disculpa, ¿cuál es la latencia real del sistema?";
  const presenter = new SimulatedAsrProvider([
    { text: question, language: "es", partials: [] }
  ]);
  const qa = new SimulatedAsrProvider(
    [{ text: question, language: "es", partials: [] }],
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
  const socket = await connectSession(server.wsBaseUrl);
  try {
    let presenterMadeCardProposal = false;
    socket.addEventListener("message", (raw) => {
      const data = (raw as { data?: unknown }).data;
      if (typeof data !== "string") {
        return;
      }
      const parsed = JSON.parse(data) as WsEvent;
      if (isCardProposal(parsed) && parsed.candidate_qa_id === "qa_latency") {
        presenterMadeCardProposal = true;
      }
    });

    const presenterTranscript = waitForEvent(
      socket,
      (event): event is Extract<WsEvent, { type: "TRANSCRIPT_UPDATE" }> =>
        event.type === "TRANSCRIPT_UPDATE" &&
        event.segment_id === "seg_001" &&
        event.is_final
    );
    presenter.pushAudioChunk(new Int16Array(1));
    await presenterTranscript;
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(presenterMadeCardProposal, false);

    const cardPromise = waitForEvent(socket, isCardProposal);
    qa.pushAudioChunk(new Int16Array(1));
    const proposal = await cardPromise;

    assert.equal(proposal.type, "ANTICIPATING");
    assert.equal(proposal.candidate_action, "SHOW_QA_CARD");
    assert.equal(proposal.candidate_qa_id, "qa_latency");
    assert.ok(Number.isFinite(proposal.confidence));
    assert.ok(proposal.confidence >= 0 && proposal.confidence <= 1);
  } finally {
    socket.close();
    await server.close();
    await presenter.stop();
    await qa.stop();
  }
});

test("LaneBWsServer maps an off-inventory final mic_qa question to an approved fallback card proposal", async () => {
  const manifest = loadExampleManifest();
  manifest.qa_bank.push({
    qa_id: "qa_fallback",
    question_patterns: ["pregunta general fuera de agenda"],
    card_payload: {
      title: "Conversación post-charla",
      key_fact: "Podemos revisar este punto al cierre de la sesión"
    }
  });
  const presenter = new SimulatedAsrProvider([]);
  const qa = new SimulatedAsrProvider(
    [{ text: "¿Tienen roadmap de integración con ERP?", language: "es", partials: [] }],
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
    const cardPromise = waitForEvent(socket, isCardProposal);
    qa.pushAudioChunk(new Int16Array(1));
    const proposal = await cardPromise;

    assert.deepEqual(proposal, {
      type: "ANTICIPATING",
      candidate_action: "SHOW_QA_CARD",
      candidate_qa_id: "qa_fallback",
      confidence: 0
    });
  } finally {
    socket.close();
    await server.close();
    await presenter.stop();
    await qa.stop();
  }
});
