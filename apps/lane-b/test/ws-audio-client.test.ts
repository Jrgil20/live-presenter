import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_LANE_B_WS_BASE_URL,
  WsAudioClient,
  createPresenterCaptureChannel,
  createQaCaptureChannel,
  pcm16ToBytes
} from "../src/index.js";
import type {
  ActiveStateSyncEvent,
  AsrSocket,
  AsrSocketConnectOptions,
  AsrSocketFactory,
  ManualOverrideEvent,
  StateTransitionEvent,
  WsEvent
} from "../src/index.js";

class FakeAsrSocket implements AsrSocket {
  readonly sent: Array<string | Uint8Array> = [];
  readonly listeners = new Map<string, Set<(event: unknown) => void>>();
  closed: { code?: number; reason?: string } | undefined;

  send(data: string | Uint8Array): void {
    this.sent.push(data);
  }

  close(code?: number, reason?: string): void {
    this.closed = { ...(code === undefined ? {} : { code }), ...(reason === undefined ? {} : { reason }) };
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    const set = this.listeners.get(type) ?? new Set<(event: unknown) => void>();
    set.add(listener);
    this.listeners.set(type, set);
  }

  emit(type: string, event: unknown = {}): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      listener(event);
    }
  }
}

function createFakeFactory(): {
  factory: AsrSocketFactory;
  sockets: FakeAsrSocket[];
  calls: Array<{ url: string; options: AsrSocketConnectOptions }>;
} {
  const sockets: FakeAsrSocket[] = [];
  const calls: Array<{ url: string; options: AsrSocketConnectOptions }> = [];
  const factory: AsrSocketFactory = (url, options) => {
    calls.push({ url, options });
    const socket = new FakeAsrSocket();
    sockets.push(socket);
    return socket;
  };
  return { factory, sockets, calls };
}

test("WsAudioClient streams presenter PCM16 frames as little-endian bytes to /ws/session", async () => {
  const current = createFakeFactory();
  const channel = createPresenterCaptureChannel(20);
  const client = new WsAudioClient({ channel, socketFactory: current.factory });

  assert.equal(client.url, `${DEFAULT_LANE_B_WS_BASE_URL}/ws/session`);
  assert.equal(client.isOpen, false);
  assert.throws(
    () =>
      client.sendEvent({
        type: "GOTO_NODE",
        target_id: "node_metrics",
        transition_ms: 400
      }),
    /not open/
  );

  const connecting = client.connect();
  const socket = current.sockets[0];
  assert.ok(socket);
  assert.deepEqual(current.calls, [{ url: "ws://127.0.0.1:8787/ws/session", options: {} }]);

  // Frames pushed before the socket opens are not sent.
  channel.pushChunk(new Int16Array(320).fill(9));
  assert.equal(socket.sent.length, 0);

  socket.emit("open");
  await connecting;
  assert.equal(client.isOpen, true);

  // 320 samples = 20 ms frame; values exercise signed little-endian encoding.
  const samples = new Int16Array(320);
  samples[0] = 0x0102;
  samples[1] = -2;
  samples[319] = 32767;
  channel.pushChunk(samples);
  assert.equal(socket.sent.length, 1);
  const sentBytes = socket.sent[0];
  assert.ok(sentBytes instanceof Uint8Array);
  assert.deepEqual(Array.from(sentBytes), Array.from(pcm16ToBytes(samples)));
  assert.deepEqual(Array.from(sentBytes.subarray(0, 4)), [0x02, 0x01, 0xfe, 0xff]);

  client.close();
  assert.deepEqual(socket.closed, { code: 1000, reason: "" });
  assert.equal(client.isOpen, false);

  // Closing detaches the channel listener and blocks further sends.
  channel.pushChunk(new Int16Array(320).fill(5));
  assert.equal(socket.sent.length, 1);
  assert.throws(
    () =>
      client.sendEvent({
        type: "ACTIVE_STATE_SYNC",
        state_version: 1,
        active_node_id: "node_arch",
        active_step_index: 0,
        pinned: false
      }),
    /not open/
  );
});

test("WsAudioClient connects mic_qa PTT to /ws/asr-proxy with role query and only sends while pressed", async () => {
  const current = createFakeFactory();
  const channel = createQaCaptureChannel(20);
  const client = new WsAudioClient({
    channel,
    endpoint: "/ws/asr-proxy",
    baseUrl: "ws://localhost:9000/",
    socketFactory: current.factory
  });

  assert.equal(client.url, "ws://localhost:9000/ws/asr-proxy?role=mic_qa");
  const connecting = client.connect();
  const socket = current.sockets[0];
  assert.ok(socket);
  socket.emit("open");
  await connecting;

  channel.pushChunk(new Int16Array(320).fill(1_000));
  assert.equal(socket.sent.length, 0);

  channel.setPushToTalkPressed(true);
  channel.pushChunk(new Int16Array(320).fill(1_000));
  assert.equal(socket.sent.length, 1);
  assert.equal((socket.sent[0] as Uint8Array).byteLength, 640);

  channel.setPushToTalkPressed(false);
  channel.pushChunk(new Int16Array(320).fill(1_000));
  assert.equal(socket.sent.length, 1);

  client.close();
});

test("WsAudioClient sends typed control events and emits only valid WsEvent messages", async () => {
  const current = createFakeFactory();
  const channel = createPresenterCaptureChannel(20);
  const client = new WsAudioClient({ channel, socketFactory: current.factory });
  const received: WsEvent[] = [];
  const unsubscribe = client.onEvent((event) => received.push(event));

  const connecting = client.connect();
  const socket = current.sockets[0];
  assert.ok(socket);
  socket.emit("open");
  await connecting;

  const activeSync: ActiveStateSyncEvent = {
    type: "ACTIVE_STATE_SYNC",
    state_version: 2,
    active_node_id: "node_arch",
    active_step_index: 1,
    pinned: false
  };
  const override: ManualOverrideEvent = {
    type: "UNDO_LAST_TRANSITION",
    target_id: "node_metrics"
  };
  const transition: StateTransitionEvent = {
    type: "GOTO_NODE",
    target_id: "node_metrics",
    transition_ms: 450
  };
  client.sendEvent(activeSync);
  client.sendEvent(override);
  client.sendEvent(transition);
  assert.deepEqual(
    socket.sent.map((item) => (typeof item === "string" ? (JSON.parse(item) as unknown) : item)),
    [activeSync, override, transition]
  );

  socket.emit("message", {
    data: JSON.stringify({ type: "LISTENING", rms_level: 0.25 })
  });
  socket.emit("message", {
    data: new TextEncoder().encode(
      JSON.stringify({
        type: "TRANSCRIPT_UPDATE",
        segment_id: "seg_1",
        text: "veamos los números",
        is_final: false,
        language: "es"
      })
    )
  });
  socket.emit("message", {
    data: JSON.stringify({
      type: "ANTICIPATING",
      candidate_action: "REVEAL_STEP",
      candidate_node_id: "node_arch",
      step_index: 1,
      confidence: 0.8
    })
  });
  socket.emit("message", {
    data: JSON.stringify({
      type: "ANTICIPATING",
      candidate_action: "SHOW_QA_CARD",
      candidate_qa_id: "qa_latency",
      confidence: 0.81
    })
  });
  socket.emit("message", { data: "not json" });
  socket.emit("message", { data: JSON.stringify({ type: "UNKNOWN_EVENT" }) });
  socket.emit("message", { data: JSON.stringify({ nope: true }) });

  assert.deepEqual(received, [
    { type: "LISTENING", rms_level: 0.25 },
    {
      type: "TRANSCRIPT_UPDATE",
      segment_id: "seg_1",
      text: "veamos los números",
      is_final: false,
      language: "es"
    },
    {
      type: "ANTICIPATING",
      candidate_action: "REVEAL_STEP",
      candidate_node_id: "node_arch",
      step_index: 1,
      confidence: 0.8
    },
    {
      type: "ANTICIPATING",
      candidate_action: "SHOW_QA_CARD",
      candidate_qa_id: "qa_latency",
      confidence: 0.81
    }
  ]);

  unsubscribe();
  socket.emit("message", { data: JSON.stringify({ type: "LISTENING", rms_level: 0.5 }) });
  assert.equal(received.length, 4);

  client.close();
});

test("WsAudioClient rejects connect on error and handles close events", async () => {
  const current = createFakeFactory();
  const channel = createPresenterCaptureChannel(20);
  const client = new WsAudioClient({ channel, endpoint: "/ws/session", socketFactory: current.factory });

  const connecting = client.connect();
  const socket = current.sockets[0];
  assert.ok(socket);
  socket.emit("error", { message: "connection refused" });
  await assert.rejects(connecting, /connection refused/);
  assert.equal(client.isOpen, false);
});
