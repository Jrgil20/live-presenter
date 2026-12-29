import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";

import {
  DeepgramAsrProvider,
  LocalWhisperAsrProvider,
  createAsrStartOptionsFromManifest,
  createLaneBWsServer,
  createNodeAsrSocketFactory,
  pcm16ToBytes,
  samplesForDurationMs
} from "../src/index.js";
import type {
  AsrProvider,
  AsrProviderStatus,
  AsrSocket,
  AsrStatusListener,
  Manifest,
  TranscriptListener,
  WsEvent
} from "../src/index.js";

const manifest = JSON.parse(
  readFileSync(new URL("../../../examples/manifest.example.json", import.meta.url), "utf8")
) as Manifest;
const startOptions = createAsrStartOptionsFromManifest(manifest.meta);

const VAD = {
  frameMs: 20,
  windowMs: 100,
  overlapMs: 50,
  silenceTimeoutMs: 100,
  maxSegmentMs: 2_000,
  preRollFrames: 0
} as const;

/** One complete utterance: speech plus enough silence to finalize it. */
function utterance(): Int16Array {
  const samples = new Int16Array(samplesForDurationMs(300));
  samples.fill(0x3000, 0, samplesForDurationMs(160));
  return samples;
}

async function waitFor(condition: () => boolean, description: string): Promise<void> {
  const deadline = Date.now() + 2_000;
  while (!condition()) {
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${description}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

async function connect(url: string): Promise<{ socket: AsrSocket; events: WsEvent[]; isClosed(): boolean }> {
  const socket = createNodeAsrSocketFactory()(url, {});
  const events: WsEvent[] = [];
  let closed = false;
  socket.addEventListener("message", (raw) => {
    const data = (raw as { readonly data?: unknown }).data;
    if (typeof data === "string") {
      events.push(JSON.parse(data) as WsEvent);
    }
  });
  socket.addEventListener("close", () => {
    closed = true;
  });
  await new Promise<void>((resolve) => socket.addEventListener("open", () => resolve()));
  return { socket, events, isClosed: () => closed };
}

/** Raw-PCM provider whose push and flush throw while `failing`. Reports no status unless told to. */
class ThrowingProvider implements AsrProvider {
  readonly audioInputMode = "raw-pcm" as const;
  failing = true;
  pushes = 0;
  private readonly statusListeners = new Set<AsrStatusListener>();

  async start(): Promise<void> {}
  async stop(): Promise<void> {}
  pushAudioChunk(): void {
    this.pushes += 1;
    if (this.failing) {
      throw new Error("provider is not listening");
    }
  }
  flush(): void {
    if (this.failing) {
      throw new Error("flush failed");
    }
  }
  onTranscript(_listener: TranscriptListener): () => void {
    return () => undefined;
  }
  onStatus(listener: AsrStatusListener): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }
  report(status: AsrProviderStatus): void {
    for (const listener of this.statusListeners) {
      listener(status);
    }
  }
}

function silenceWarnings(t: TestContext): { count(): number } {
  const mock = t.mock.method(console, "warn", () => undefined);
  return { count: () => mock.mock.callCount() };
}

test("LocalWhisperAsrProvider keeps listening after failures, reports degraded once per outage and recovers (R-AU-07)", async () => {
  const outcomes = ["fail", "fail", "ok", "malformed", "empty"];
  const provider = new LocalWhisperAsrProvider({
    transcriber: {
      async transcribeWindow() {
        const outcome = outcomes.shift();
        if (outcome === "fail") {
          throw new Error("worker unreachable");
        }
        if (outcome === "malformed") {
          return {} as { text: string };
        }
        return { text: outcome === "ok" ? "veamos los números" : "", language: "es" };
      }
    },
    emitPartials: false,
    vad: VAD
  });
  const log: string[] = [];
  provider.onStatus((status) => log.push(status.state));
  provider.onTranscript((frame) => log.push(frame.text));
  await provider.start(startOptions);

  for (let index = 0; index < 5; index += 1) {
    provider.pushAudioChunk(utterance());
    await provider.flush();
  }
  // `listening` precedes the recovering transcript, and an empty transcript is also a success.
  assert.deepEqual(log, [
    "listening",
    "degraded",
    "listening",
    "veamos los números",
    "degraded",
    "listening"
  ]);

  await provider.stop();
  assert.throws(() => provider.pushAudioChunk(utterance()), /not listening/);
});

test("LocalWhisperAsrProvider does not report degraded for a request that fails while stopping", async () => {
  let rejectRequest: ((error: Error) => void) | undefined;
  const provider = new LocalWhisperAsrProvider({
    transcriber: {
      transcribeWindow: () =>
        new Promise((_resolve, reject) => {
          rejectRequest = reject;
        })
    },
    emitPartials: false,
    vad: VAD
  });
  const states: string[] = [];
  provider.onStatus((status) => states.push(status.state));
  await provider.start(startOptions);
  provider.pushAudioChunk(utterance());
  await waitFor(() => rejectRequest !== undefined, "in-flight request");
  const stopping = provider.stop();
  rejectRequest?.(new Error("aborted"));
  await stopping;
  assert.deepEqual(states, ["listening", "stopped"]);
});

test("/ws/session survives a failed Whisper request: safe-hold, live controls, then voice recovery (R-AU-07, R-RT-10)", async () => {
  let failing = true;
  const provider = new LocalWhisperAsrProvider({
    transcriber: {
      async transcribeWindow() {
        if (failing) {
          throw new Error("worker unreachable");
        }
        return { text: "veamos los números", language: "es" };
      }
    },
    emitPartials: false,
    vad: VAD
  });
  await provider.start(startOptions);
  const server = await createLaneBWsServer({ manifest, presenterAsrProvider: provider });
  try {
    const mic = await connect(`${server.wsBaseUrl}/ws/session`);
    const hud = await connect(`${server.wsBaseUrl}/ws/session`);

    mic.socket.send(pcm16ToBytes(utterance()));
    await waitFor(() => server.engine.isInSafeHold(), "safe-hold");
    mic.socket.send(pcm16ToBytes(utterance()));
    const health = (await (await fetch(`${server.baseUrl}/health`)).json()) as Record<string, unknown>;
    assert.equal(health.asrState, "degraded");
    assert.equal(health.safeHold, true);

    hud.socket.send(JSON.stringify({ type: "GOTO_NODE", target_id: "node_arch", transition_ms: 450 }));
    await waitFor(() => server.trace.toJsonString(false).includes("node_arch"), "manual transition in trace");
    assert.equal(hud.events.some((event) => event.type === "ANTICIPATING"), false);

    failing = false;
    mic.socket.send(pcm16ToBytes(utterance()));
    await waitFor(
      () => hud.events.some((event) => event.type === "TRANSCRIPT_UPDATE"),
      "transcript after recovery"
    );
    assert.equal(server.engine.isInSafeHold(), false);
    assert.equal(mic.isClosed(), false);
    assert.equal(hud.isClosed(), false);
  } finally {
    await server.close();
    await provider.stop();
  }
});

test("/ws/session survives Deepgram pushes after the upstream connection drops", async () => {
  const listeners = new Map<string, (event: unknown) => void>();
  const upstream: AsrSocket = {
    send: () => undefined,
    close: () => undefined,
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      listeners.set(type, listener);
    }
  };
  const provider = new DeepgramAsrProvider({ apiKey: "test-key", socketFactory: () => upstream });
  const starting = provider.start(startOptions);
  listeners.get("open")?.({});
  await starting;
  const server = await createLaneBWsServer({ manifest, presenterAsrProvider: provider });
  try {
    listeners.get("close")?.({ code: 1011 });
    assert.equal(server.engine.isInSafeHold(), true);
    const mic = await connect(`${server.wsBaseUrl}/ws/session`);
    mic.socket.send(pcm16ToBytes(utterance()));
    await waitFor(() => mic.events.some((event) => event.type === "LISTENING"), "audio processed");
    mic.socket.close();
    assert.equal((await fetch(`${server.baseUrl}/health`)).status, 200);
    // The provider's own reason is kept.
    assert.match(server.engine.getState().safeHoldReason ?? "", /1011/);
  } finally {
    await server.close();
    await provider.stop();
  }
});

test("a throwing presenter push marks safe-hold once, survives disconnect flush and clears on the next delivery", async (t) => {
  const warnings = silenceWarnings(t);
  const provider = new ThrowingProvider();
  const server = await createLaneBWsServer({ manifest, presenterAsrProvider: provider });
  try {
    const first = await connect(`${server.wsBaseUrl}/ws/session`);
    first.socket.send(pcm16ToBytes(utterance()));
    first.socket.send(pcm16ToBytes(utterance()));
    await waitFor(() => provider.pushes === 2, "two pushes");
    assert.match(server.engine.getState().safeHoldReason ?? "", /mic_presenter audio push failed/);
    assert.equal(warnings.count(), 1);
    first.socket.close();

    const second = await connect(`${server.wsBaseUrl}/ws/session`);
    provider.failing = false;
    second.socket.send(pcm16ToBytes(utterance()));
    await waitFor(() => !server.engine.isInSafeHold(), "recovery");

    // Once the provider reports degraded itself, only its own `listening` ends safe-hold.
    provider.failing = true;
    second.socket.send(pcm16ToBytes(utterance()));
    await waitFor(() => server.engine.isInSafeHold(), "second outage");
    provider.report({ state: "degraded", reason: "upstream down" });
    provider.failing = false;
    const pushes = provider.pushes;
    second.socket.send(pcm16ToBytes(utterance()));
    await waitFor(() => provider.pushes > pushes, "push while degraded");
    assert.equal(server.engine.getState().safeHoldReason, "upstream down");
    provider.report({ state: "listening" });
    assert.equal(server.engine.isInSafeHold(), false);
  } finally {
    await server.close();
  }
});

test("a failing mic_qa makes Q&A manual without putting the presenter router in safe-hold (R-AU-02, R-AU-03)", async (t) => {
  silenceWarnings(t);
  const presenter = new ThrowingProvider();
  presenter.failing = false;
  const qa = new ThrowingProvider();
  const server = await createLaneBWsServer({
    manifest,
    presenterAsrProvider: presenter,
    qaAsrProvider: qa
  });
  try {
    const client = await connect(`${server.wsBaseUrl}/ws/session?role=mic_qa`);
    client.socket.send(pcm16ToBytes(utterance()));
    await waitFor(() => !server.qaRouter.isMicQaAvailable, "manual Q&A fallback");
    assert.equal(server.engine.isInSafeHold(), false);
    assert.equal(client.isClosed(), false);

    qa.failing = false;
    client.socket.send(pcm16ToBytes(utterance()));
    await waitFor(() => server.qaRouter.isMicQaAvailable, "mic_qa recovery");
    qa.report({ state: "degraded" });
    assert.equal(server.qaRouter.isMicQaAvailable, false);
    qa.report({ state: "listening" });
    assert.equal(server.qaRouter.isMicQaAvailable, true);
  } finally {
    await server.close();
  }
});

test("/ws/asr-proxy failures close or reject only that client", async () => {
  const presenter = new ThrowingProvider();
  presenter.failing = false;
  let createFails = false;
  const server = await createLaneBWsServer({
    manifest,
    presenterAsrProvider: presenter,
    createProxyAsrProvider: () => {
      if (createFails) {
        throw new Error("missing key");
      }
      return new ThrowingProvider();
    }
  });
  try {
    const session = await connect(`${server.wsBaseUrl}/ws/session`);
    const proxy = await connect(`${server.wsBaseUrl}/ws/asr-proxy`);
    proxy.socket.send(pcm16ToBytes(utterance()));
    await waitFor(() => proxy.isClosed(), "proxy client close");

    createFails = true;
    const rejected = createNodeAsrSocketFactory()(`${server.wsBaseUrl}/ws/asr-proxy`, {});
    await new Promise<void>((resolve) => rejected.addEventListener("error", () => resolve()));

    assert.equal(session.isClosed(), false);
    assert.equal((await fetch(`${server.baseUrl}/health`)).status, 200);
  } finally {
    await server.close();
  }
});
