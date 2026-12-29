import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as net from "node:net";
import { test } from "node:test";

import { SimulatedAsrProvider, createLaneBWsServer, createNodeAsrSocketFactory } from "../src/index.js";
import type { Manifest } from "../src/index.js";

const manifest = JSON.parse(
  readFileSync(new URL("../../../examples/manifest.example.json", import.meta.url), "utf8")
) as Manifest;

const MALFORMED_TARGETS = ["//", "///", "//?role=mic_qa", "http://", "http://[", "//host:99999/health"];
const UPGRADE_HEADERS = [
  "Upgrade: websocket",
  "Connection: Upgrade",
  "Sec-WebSocket-Version: 13",
  "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ=="
];

/** Sends a raw request, since `fetch` would normalize the malformed target, and returns the status line. */
function rawStatusLine(port: number, target: string, headers: readonly string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = net.connect(port, "127.0.0.1", () => {
      socket.write([`GET ${target} HTTP/1.1`, "Host: localhost", ...headers, "", ""].join("\r\n"));
    });
    let response = "";
    socket.setTimeout(2_000, () => socket.destroy(new Error(`No response for ${target}`)));
    socket.on("data", (chunk: Buffer) => {
      response += chunk.toString("latin1");
    });
    socket.on("error", reject);
    socket.on("close", () => resolve(response.split("\r\n")[0] ?? ""));
  });
}

test("malformed HTTP and WebSocket request URLs get 400 and leave the server and its clients running", async () => {
  const server = await createLaneBWsServer({
    manifest,
    presenterAsrProvider: new SimulatedAsrProvider([])
  });
  try {
    const client = createNodeAsrSocketFactory()(`${server.wsBaseUrl}/ws/session`, {});
    let clientClosed = false;
    client.addEventListener("close", () => {
      clientClosed = true;
    });
    await new Promise<void>((resolve) => client.addEventListener("open", () => resolve()));

    for (const target of MALFORMED_TARGETS) {
      assert.equal(
        await rawStatusLine(server.port, target, ["Connection: close"]),
        "HTTP/1.1 400 Bad Request",
        `HTTP ${target}`
      );
      assert.equal(
        await rawStatusLine(server.port, target, UPGRADE_HEADERS),
        "HTTP/1.1 400 Bad Request",
        `upgrade ${target}`
      );
    }

    // The Origin check still runs first.
    assert.equal(
      await rawStatusLine(server.port, "//", ["Origin: https://evil.example", "Connection: close"]),
      "HTTP/1.1 403 Forbidden"
    );
    assert.equal((await fetch(`${server.baseUrl}/health?x=1`)).status, 200);
    assert.equal((await fetch(`${server.baseUrl}/missing`)).status, 404);
    assert.equal(clientClosed, false);
  } finally {
    await server.close();
  }
});
