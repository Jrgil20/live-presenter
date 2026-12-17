import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as http from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import { test } from "node:test";

import {
  SimulatedAsrProvider,
  WS_OPCODE_BINARY,
  WS_OPCODE_PING,
  WS_OPCODE_PONG,
  WebSocketFrameReceiver,
  computeWebSocketAccept,
  createLaneBWsServer,
  createNodeAsrSocketFactory,
  encodeWebSocketFrame,
  generateWebSocketKey
} from "../src/index.js";
import type { AsrSocket, DecodedWsFrame, Manifest } from "../src/index.js";

function loadExampleManifest(): Manifest {
  const url = new URL("../../../examples/manifest.example.json", import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as Manifest;
}

test("WebSocketFrameReceiver reassembles a 16-bit-length frame split across multiple TCP chunks", () => {
  const payload = Uint8Array.from({ length: 300 }, (_, index) => (index * 7) % 256);
  const frame = encodeWebSocketFrame(WS_OPCODE_BINARY, payload, {
    mask: true,
    maskBytes: Uint8Array.from([0x12, 0x34, 0x56, 0x78])
  });

  // RFC 6455: FIN + binary opcode, masked, extended 16-bit payload length 300.
  assert.equal(frame[0], 0x80 | WS_OPCODE_BINARY);
  assert.equal((frame[1] ?? 0) & 0x80, 0x80);
  assert.equal((frame[1] ?? 0) & 0x7f, 126);
  assert.equal(new DataView(frame.buffer).getUint16(2, false), 300);

  const receiver = new WebSocketFrameReceiver();
  const chunkSizes = [1, 1, 2, 3, 5, 8, 13, 21];
  let offset = 0;
  const decoded: DecodedWsFrame[] = [];
  for (const size of chunkSizes) {
    decoded.push(...receiver.push(frame.subarray(offset, offset + size)));
    offset += size;
    assert.equal(decoded.length, 0);
  }
  decoded.push(...receiver.push(frame.subarray(offset)));

  assert.equal(decoded.length, 1);
  const decodedFrame = decoded[0];
  assert.ok(decodedFrame);
  assert.equal(decodedFrame.opcode, WS_OPCODE_BINARY);
  assert.equal(decodedFrame.fin, true);
  assert.deepEqual(Array.from(decodedFrame.payload), Array.from(payload));
});

test("WebSocketFrameReceiver handles 7-bit/16-bit boundaries, control frames and maxPayloadBytes", () => {
  const receiver = new WebSocketFrameReceiver();

  const smallPayload = new Uint8Array(125).fill(0xab);
  const smallFrame = encodeWebSocketFrame(WS_OPCODE_BINARY, smallPayload, { mask: false });
  assert.equal((smallFrame[1] ?? 0) & 0x7f, 125);
  const [smallDecoded] = receiver.push(smallFrame);
  assert.ok(smallDecoded);
  assert.deepEqual(Array.from(smallDecoded.payload), Array.from(smallPayload));

  const boundaryPayload = new Uint8Array(126).fill(0xcd);
  const boundaryFrame = encodeWebSocketFrame(WS_OPCODE_BINARY, boundaryPayload, { mask: false });
  assert.equal((boundaryFrame[1] ?? 0) & 0x7f, 126);
  assert.equal(new DataView(boundaryFrame.buffer).getUint16(2, false), 126);
  const [boundaryDecoded] = receiver.push(boundaryFrame);
  assert.ok(boundaryDecoded);
  assert.deepEqual(Array.from(boundaryDecoded.payload), Array.from(boundaryPayload));

  const pingFrame = encodeWebSocketFrame(WS_OPCODE_PING, new TextEncoder().encode("ping!"), {
    mask: true,
    maskBytes: Uint8Array.from([1, 2, 3, 4])
  });
  const [pingDecoded] = receiver.push(pingFrame);
  assert.ok(pingDecoded);
  assert.equal(pingDecoded.opcode, WS_OPCODE_PING);
  assert.equal(new TextDecoder().decode(pingDecoded.payload), "ping!");

  const pongFrame = encodeWebSocketFrame(WS_OPCODE_PONG, new TextEncoder().encode("ping!"), {
    mask: false
  });
  const [pongDecoded] = receiver.push(pongFrame);
  assert.ok(pongDecoded);
  assert.equal(pongDecoded.opcode, WS_OPCODE_PONG);
  assert.equal(new TextDecoder().decode(pongDecoded.payload), "ping!");

  const limited = new WebSocketFrameReceiver(8);
  const oversized = encodeWebSocketFrame(WS_OPCODE_BINARY, new Uint8Array(9), {
    mask: true,
    maskBytes: Uint8Array.from([5, 6, 7, 8])
  });
  // Rejection happens as soon as the length header is visible, even before the payload arrives.
  assert.throws(() => limited.push(oversized.subarray(0, 4)), /maxPayloadBytes \(8\)/);

  const sixtyFourBit = new Uint8Array(14);
  sixtyFourBit[0] = 0x80 | WS_OPCODE_BINARY;
  sixtyFourBit[1] = 127;
  new DataView(sixtyFourBit.buffer).setBigUint64(2, 70_000n, false);
  assert.throws(() => limited.push(sixtyFourBit), /maxPayloadBytes \(8\)/);
});

test("NodeAsrWebSocket answers a server ping with a masked pong carrying the same payload", async () => {
  const receivedFrames: Array<{ opcode: number; payload: Uint8Array }> = [];
  const rawChunks: Uint8Array[] = [];
  let resolvePong: (() => void) | undefined;
  const pongReceived = new Promise<void>((resolve) => {
    resolvePong = resolve;
  });

  const server = http.createServer();
  const upstreamSockets = new Set<Duplex>();
  server.on("upgrade", (req, socket) => {
    upstreamSockets.add(socket);
    socket.on("close", () => upstreamSockets.delete(socket));
    const key = req.headers["sec-websocket-key"];
    socket.write(
      [
        "HTTP/1.1 101 Switching Protocols",
        "Upgrade: websocket",
        "Connection: Upgrade",
        `Sec-WebSocket-Accept: ${computeWebSocketAccept(String(key))}`,
        "",
        ""
      ].join("\r\n")
    );
    const receiver = new WebSocketFrameReceiver();
    socket.on("data", (chunk: Buffer) => {
      const bytes = new Uint8Array(chunk);
      rawChunks.push(bytes);
      for (const frame of receiver.push(bytes)) {
        receivedFrames.push({
          opcode: frame.opcode,
          payload: frame.payload
        });
        if (frame.opcode === WS_OPCODE_PONG) {
          resolvePong?.();
        }
      }
    });
    socket.write(
      encodeWebSocketFrame(WS_OPCODE_PING, new TextEncoder().encode("keepalive"), { mask: false })
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;

  let client: AsrSocket | undefined;
  try {
    client = createNodeAsrSocketFactory()(`ws://127.0.0.1:${port}/ws/session`, {});
    await new Promise<void>((resolve) => client?.addEventListener("open", () => resolve()));
    await pongReceived;

    assert.equal(receivedFrames.length, 1);
    const pong = receivedFrames[0];
    assert.ok(pong);
    assert.equal(pong.opcode, WS_OPCODE_PONG);
    assert.equal(new TextDecoder().decode(pong.payload), "keepalive");
    // Raw frame bytes start with FIN + pong opcode and mask bit set.
    const firstChunk = rawChunks[0];
    assert.ok(firstChunk);
    assert.equal(firstChunk[0], 0x80 | WS_OPCODE_PONG);
    assert.equal((firstChunk[1] ?? 0) & 0x80, 0x80);
    client.close();
  } finally {
    client?.close();
    for (const socket of upstreamSockets) {
      socket.destroy();
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("LaneBWsServer replies to a client ping with an unmasked pong frame", async () => {
  const manifest = loadExampleManifest();
  const presenterAsr = new SimulatedAsrProvider([]);
  await presenterAsr.start({
    domainContext: manifest.meta.domain_context,
    glossaryBias: manifest.meta.glossary_bias,
    languageHint: "auto"
  });
  const server = await createLaneBWsServer({
    manifest,
    presenterAsrProvider: presenterAsr
  });

  let socket: Duplex | undefined;
  try {
    const key = generateWebSocketKey();
    const pongPayload = new TextEncoder().encode("lane-b-ping");
    const response = await new Promise<{
      statusCode: number | undefined;
      accept: string | undefined;
      socket: Duplex;
      head: Buffer;
    }>((resolve, reject) => {
      const req = http.request({
        hostname: "127.0.0.1",
        port: server.port,
        path: "/ws/session",
        method: "GET",
        headers: {
          Upgrade: "websocket",
          Connection: "Upgrade",
          "Sec-WebSocket-Version": "13",
          "Sec-WebSocket-Key": key
        }
      });
      req.on("upgrade", (res, upgradedSocket, head) => {
        resolve({
          statusCode: res.statusCode,
          accept: res.headers["sec-websocket-accept"],
          socket: upgradedSocket,
          head
        });
      });
      req.on("error", reject);
      req.end();
    });

    assert.equal(response.statusCode, 101);
    assert.equal(response.accept, computeWebSocketAccept(key));
    socket = response.socket;

    const receiver = new WebSocketFrameReceiver();
    const pong = await new Promise<{ opcode: number; payload: Uint8Array; fin: boolean }>(
      (resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("Timed out waiting for pong")), 2_000);
        const handleChunk = (chunk: Uint8Array): void => {
          for (const frame of receiver.push(chunk)) {
            if (frame.opcode === WS_OPCODE_PONG) {
              clearTimeout(timer);
              resolve(frame);
            }
          }
        };
        socket?.on("data", (chunk: Buffer) => handleChunk(new Uint8Array(chunk)));
        if (response.head.byteLength > 0) {
          handleChunk(new Uint8Array(response.head));
        }
        socket?.write(
          encodeWebSocketFrame(WS_OPCODE_PING, pongPayload, {
            mask: true,
            maskBytes: Uint8Array.from([9, 8, 7, 6])
          })
        );
      }
    );

    assert.equal(pong.opcode, WS_OPCODE_PONG);
    assert.equal(pong.fin, true);
    assert.deepEqual(Array.from(pong.payload), Array.from(pongPayload));
  } finally {
    socket?.destroy();
    await server.close();
    await presenterAsr.stop();
  }
});
