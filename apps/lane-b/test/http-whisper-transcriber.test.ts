import assert from "node:assert/strict";
import { test } from "node:test";

import { HttpWhisperWindowTranscriber, pcm16ToBytes } from "../src/index.js";
import type { WhisperWindowRequest } from "../src/index.js";

test("HttpWhisperWindowTranscriber POSTs PCM16 base64 and window metadata to the local worker", async () => {
  let capturedUrl = "";
  let capturedMethod = "";
  let capturedHeaders: Record<string, string> = {};
  let capturedBody: Record<string, unknown> = {};

  const transcriber = new HttpWhisperWindowTranscriber({
    endpointUrl: "http://127.0.0.1:9001/transcribe",
    headers: { "x-worker-token": "local-test-token" },
    fetchFn: async (input, init) => {
      capturedUrl = String(input);
      capturedMethod = init?.method ?? "";
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      capturedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return {
        ok: true,
        status: 200,
        async json() {
          return { text: "veamos los números", language: "es" };
        }
      };
    }
  });

  const samples = Int16Array.from([0x0102, -2, 32767, -32768]);
  const request: WhisperWindowRequest = {
    samples,
    sampleRate: 16_000,
    initialPrompt: "Live Presenter pitch\nGlossary: cold-start, pipeline",
    languageHint: "auto",
    isSegmentFinal: true
  };

  const response = await transcriber.transcribeWindow(request);

  assert.deepEqual(response, { text: "veamos los números", language: "es" });
  assert.equal(capturedUrl, "http://127.0.0.1:9001/transcribe");
  assert.equal(capturedMethod, "POST");
  assert.equal(capturedHeaders["content-type"], "application/json");
  assert.equal(capturedHeaders["x-worker-token"], "local-test-token");
  assert.equal(capturedBody.sampleRate, 16_000);
  assert.equal(capturedBody.initialPrompt, request.initialPrompt);
  assert.equal(capturedBody.languageHint, "auto");
  assert.equal(capturedBody.isSegmentFinal, true);
  assert.equal(typeof capturedBody.pcm16Base64, "string");
  const decodedBytes = new Uint8Array(Buffer.from(String(capturedBody.pcm16Base64), "base64"));
  assert.deepEqual(Array.from(decodedBytes), Array.from(pcm16ToBytes(samples)));
});

test("HttpWhisperWindowTranscriber rejects HTTP errors and malformed worker responses", async () => {
  const httpError = new HttpWhisperWindowTranscriber({
    endpointUrl: "http://127.0.0.1:9001/transcribe",
    fetchFn: async () => ({
      ok: false,
      status: 503,
      async json() {
        return { error: "busy" };
      }
    })
  });
  await assert.rejects(
    () =>
      httpError.transcribeWindow({
        samples: Int16Array.from([1, 2]),
        sampleRate: 16_000,
        initialPrompt: "Pitch",
        languageHint: "auto",
        isSegmentFinal: false
      }),
    /Whisper worker HTTP 503/
  );

  const malformed = new HttpWhisperWindowTranscriber({
    endpointUrl: "http://127.0.0.1:9001/transcribe",
    fetchFn: async () => ({
      ok: true,
      status: 200,
      async json() {
        return { text: 42, language: "es" };
      }
    })
  });
  await assert.rejects(
    () =>
      malformed.transcribeWindow({
        samples: Int16Array.from([1, 2]),
        sampleRate: 16_000,
        initialPrompt: "Pitch",
        languageHint: "auto",
        isSegmentFinal: false
      }),
    /missing text/
  );

  const textOnly = new HttpWhisperWindowTranscriber({
    endpointUrl: "http://127.0.0.1:9001/transcribe",
    fetchFn: async () => ({
      ok: true,
      status: 200,
      async json() {
        return { text: "next point" };
      }
    })
  });
  assert.deepEqual(
    await textOnly.transcribeWindow({
      samples: Int16Array.from([1, 2]),
      sampleRate: 16_000,
      initialPrompt: "Pitch",
      languageHint: "en",
      isSegmentFinal: true
    }),
    { text: "next point" }
  );

  assert.throws(
    () => new HttpWhisperWindowTranscriber({ endpointUrl: "   " }),
    /endpointUrl must not be empty/
  );
});
