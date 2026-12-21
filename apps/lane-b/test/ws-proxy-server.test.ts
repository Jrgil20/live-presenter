import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as http from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { test } from "node:test";

import {
  AssemblyAiAsrProvider,
  DeepgramAsrProvider,
  SimulatedAsrProvider,
  WS_OPCODE_BINARY,
  WS_OPCODE_CLOSE,
  WS_OPCODE_TEXT,
  WebSocketFrameReceiver,
  computeWebSocketAccept,
  createLaneBWsServer,
  createNodeAsrSocketFactory,
  encodeWebSocketFrame,
  pcm16ToBytes,
  samplesForDurationMs
} from "../src/index.js";
import type { AsrSocket, Manifest, WsEvent } from "../src/index.js";

function loadExampleManifest(): Manifest {
  const url = new URL("../../../examples/manifest.example.json", import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as Manifest;
}

interface FakeUpstreamWsServer {
  readonly wsUrl: string;
  readonly receivedAuthHeaders: string[];
  readonly receivedBinaryBytes: number[];
  close(): Promise<void>;
}

async function startFakeUpstreamWsServer(
  onBinary: (socket: Duplex, bytes: Uint8Array) => void,
  onOpen?: (socket: Duplex) => void
): Promise<FakeUpstreamWsServer> {
  const receivedAuthHeaders: string[] = [];
  const receivedBinaryBytes: number[] = [];
  const openSockets = new Set<Duplex>();

  const server = http.createServer();
  server.on("upgrade", (req, socket) => {
    const auth = req.headers.authorization;
    if (typeof auth === "string") {
      receivedAuthHeaders.push(auth);
    }
    const key = req.headers["sec-websocket-key"];
    assert.equal(typeof key, "string");
    const accept = computeWebSocketAccept(String(key));
    socket.write(
      [
        "HTTP/1.1 101 Switching Protocols",
        "Upgrade: websocket",
        "Connection: Upgrade",
        `Sec-WebSocket-Accept: ${accept}`,
        "",
        ""
      ].join("\r\n")
    );
    openSockets.add(socket);
    socket.on("close", () => openSockets.delete(socket));
    const receiver = new WebSocketFrameReceiver();
    socket.on("data", (chunk: Buffer) => {
      for (const frame of receiver.push(new Uint8Array(chunk))) {
        if (frame.opcode === WS_OPCODE_BINARY) {
          receivedBinaryBytes.push(frame.payload.byteLength);
          onBinary(socket, frame.payload);
        } else if (frame.opcode === WS_OPCODE_CLOSE) {
          socket.end();
        }
      }
    });
    onOpen?.(socket);
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;

  return {
    wsUrl: `ws://127.0.0.1:${port}/v3/ws`,
    receivedAuthHeaders,
    receivedBinaryBytes,
    async close() {
      for (const sock of openSockets) {
        sock.destroy();
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  };
}

function sendServerJson(socket: Duplex, payload: unknown): void {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  socket.write(encodeWebSocketFrame(WS_OPCODE_TEXT, bytes, { mask: false }));
}

function waitForEvent<T>(
  socket: AsrSocket,
  predicate: (event: T) => boolean,
  timeoutMs = 2_000
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out waiting for WS event")), timeoutMs);
    socket.addEventListener("message", (raw) => {
      const data = (raw as { data?: unknown }).data;
      if (typeof data !== "string") {
        return;
      }
      const parsed = JSON.parse(data) as T;
      if (predicate(parsed)) {
        clearTimeout(timer);
        resolve(parsed);
      }
    });
  });
}

test("createNodeAsrSocketFactory authenticates AssemblyAI and Deepgram with server HTTP headers over real loopback WS", async () => {
  const aaiUpstream = await startFakeUpstreamWsServer(
    (socket) => {
      sendServerJson(socket, {
        type: "Turn",
        turn_order: 0,
        end_of_turn: true,
        transcript: "veamos los números",
        language_code: "es"
      });
    },
    (socket) => {
      sendServerJson(socket, { type: "Begin", id: "loopback_aai" });
    }
  );

  const dgUpstream = await startFakeUpstreamWsServer((socket) => {
    sendServerJson(socket, {
      type: "Results",
      is_final: true,
      speech_final: true,
      channel: {
        alternatives: [{ transcript: "next point", languages: ["en"], words: [] }]
      }
    });
  });

  try {
    const socketFactory = createNodeAsrSocketFactory();
    const aai = new AssemblyAiAsrProvider({
      apiKey: "server-secret-aai",
      endpointUrl: aaiUpstream.wsUrl,
      authMode: "header",
      socketFactory
    });
    const aaiFrames: WsEvent[] = [];
    aai.onTranscript((frame) => aaiFrames.push(frame));

    await aai.start({
      domainContext: "Live Presenter pitch",
      glossaryBias: ["cold-start"],
      languageHint: "auto"
    });
    assert.deepEqual(aaiUpstream.receivedAuthHeaders, ["server-secret-aai"]);

    aai.pushAudioChunk(new Int16Array(320).fill(500));
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(aaiUpstream.receivedBinaryBytes[0], 640);
    assert.equal(aaiFrames.length, 1);
    assert.equal((aaiFrames[0] as { text?: string }).text, "veamos los números");
    await aai.stop();

    const dg = new DeepgramAsrProvider({
      apiKey: "server-secret-dg",
      endpointUrl: dgUpstream.wsUrl,
      authMode: "header",
      socketFactory
    });
    const dgFrames: WsEvent[] = [];
    dg.onTranscript((frame) => dgFrames.push(frame));

    await dg.start({
      domainContext: "Live Presenter pitch",
      glossaryBias: ["pipeline"],
      languageHint: "auto"
    });
    assert.deepEqual(dgUpstream.receivedAuthHeaders, ["Token server-secret-dg"]);

    dg.pushAudioChunk(new Int16Array(320).fill(700));
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(dgFrames.length, 1);
    assert.equal((dgFrames[0] as { text?: string }).text, "next point");
    await dg.stop();
  } finally {
    await aaiUpstream.close();
    await dgUpstream.close();
  }
});

test("LaneBWsServer /ws/asr-proxy hides server API keys from browser clients and forwards TRANSCRIPT_UPDATE", async () => {
  const manifest = loadExampleManifest();
  const upstream = await startFakeUpstreamWsServer(
    (socket) => {
      sendServerJson(socket, {
        type: "Turn",
        turn_order: 0,
        end_of_turn: true,
        transcript: "siguiente punto",
        language_code: "es"
      });
    },
    (socket) => {
      sendServerJson(socket, { type: "Begin", id: "proxy_sess" });
    }
  );

  const presenterAsr = new SimulatedAsrProvider([]);
  await presenterAsr.start({
    domainContext: manifest.meta.domain_context,
    glossaryBias: manifest.meta.glossary_bias,
    languageHint: "auto"
  });

  const server = await createLaneBWsServer({
    manifest,
    presenterAsrProvider: presenterAsr,
    createProxyAsrProvider: () =>
      new AssemblyAiAsrProvider({
        apiKey: "top-secret-never-sent-to-browser",
        endpointUrl: upstream.wsUrl,
        authMode: "header",
        socketFactory: createNodeAsrSocketFactory()
      })
  });

  try {
    const client = createNodeAsrSocketFactory()(`${server.wsBaseUrl}/ws/asr-proxy?role=mic_presenter`, {});
    await new Promise<void>((resolve) => client.addEventListener("open", () => resolve()));

    const framePromise = waitForEvent<{ type: string; text: string }>(
      client,
      (ev) => ev.type === "TRANSCRIPT_UPDATE"
    );
    client.send(pcm16ToBytes(new Int16Array(320).fill(1_000)));
    const received = await framePromise;

    assert.equal(received.type, "TRANSCRIPT_UPDATE");
    assert.equal(received.text, "siguiente punto");
    assert.equal(JSON.stringify(received).includes("top-secret"), false);
    assert.deepEqual(upstream.receivedAuthHeaders, ["top-secret-never-sent-to-browser"]);

    client.close();
  } finally {
    await server.close();
    await presenterAsr.stop();
    await upstream.close();
  }
});

test("LaneBWsServer /ws/session emits contract 0.3.0 events, records /trace and rejects untrusted origins", async () => {
  const manifest = loadExampleManifest();
  const presenterAsr = new SimulatedAsrProvider([
    { text: "veamos los números", language: "es", partials: [] }
  ]);
  await presenterAsr.start({
    domainContext: manifest.meta.domain_context,
    glossaryBias: manifest.meta.glossary_bias,
    languageHint: "auto"
  });

  const server = await createLaneBWsServer({
    manifest,
    presenterAsrProvider: presenterAsr
  });

  try {
    // Untrusted cross-site Origin is rejected with HTTP 403.
    const evilRes = await fetch(`${server.baseUrl}/health`, {
      headers: { origin: "https://evil.example" }
    });
    assert.equal(evilRes.status, 403);

    const healthRes = await fetch(`${server.baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as { status: string; safeHold: boolean };
    assert.equal(health.status, "ok");
    assert.equal(health.safeHold, false);

    // Connect HUD client to /ws/session.
    const client = createNodeAsrSocketFactory()(`${server.wsBaseUrl}/ws/session`, {
      headers: { Origin: "http://localhost:5173" }
    });
    await new Promise<void>((resolve) => client.addEventListener("open", () => resolve()));

    const received: WsEvent[] = [];
    client.addEventListener("message", (raw) => {
      const data = (raw as { data?: unknown }).data;
      if (typeof data === "string") {
        received.push(JSON.parse(data) as WsEvent);
      }
    });

    client.send(
      JSON.stringify({
        type: "ACTIVE_STATE_SYNC",
        state_version: 1,
        active_node_id: "node_arch",
        active_step_index: 0,
        pinned: false
      })
    );

    const anticipatingPromise = waitForEvent<WsEvent>(
      client,
      (ev) => ev.type === "ANTICIPATING"
    );

    // Send 340 ms of voiced PCM16 audio to trigger VAD LISTENING + window -> SimulatedAsrProvider.
    const voiced = new Int16Array(samplesForDurationMs(340)).fill(0x4000);
    client.send(pcm16ToBytes(voiced));

    const anticipating = await anticipatingPromise;
    assert.deepEqual(anticipating, {
      type: "ANTICIPATING",
      candidate_node_id: "node_metrics",
      confidence: 0.9
    });
    assert.ok(received.some((ev) => ev.type === "LISTENING"));
    assert.ok(received.some((ev) => ev.type === "TRANSCRIPT_UPDATE"));

    // Confirm transition from HUD -> recorded in /trace.
    client.send(
      JSON.stringify({
        type: "GOTO_NODE",
        target_id: "node_metrics",
        transition_ms: 450
      })
    );
    await new Promise((resolve) => setTimeout(resolve, 30));

    const traceRes = await fetch(`${server.baseUrl}/trace`);
    assert.equal(traceRes.status, 200);
    assert.deepEqual(await traceRes.json(), [
      { type: "GOTO_NODE", target_id: "node_metrics", transition_ms: 450 }
    ]);

    client.close();
  } finally {
    await server.close();
    await presenterAsr.stop();
  }
});
