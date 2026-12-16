import assert from "node:assert/strict";
import { test } from "node:test";

import {
  LocalWhisperAsrProvider,
  buildWhisperDomainPrompt,
  samplesForDurationMs
} from "../src/index.js";
import type {
  AsrProviderStatus,
  TranscriptUpdateEvent,
  WhisperWindowRequest,
  WhisperWindowTranscriber
} from "../src/index.js";

function voiced(durationMs: number, amplitude = 0x3000): Int16Array {
  return new Int16Array(samplesForDurationMs(durationMs)).fill(amplitude);
}

function silence(durationMs: number): Int16Array {
  return new Int16Array(samplesForDurationMs(durationMs));
}

test("LocalWhisperAsrProvider gates silence with VAD, emits overlapping partial/final sharing segment_id and passes domain prompt", async () => {
  const requests: WhisperWindowRequest[] = [];
  const transcriber: WhisperWindowTranscriber = {
    async transcribeWindow(request) {
      requests.push(request);
      return {
        text: request.isSegmentFinal ? "veamos los números" : "veamos los",
        language: "es"
      };
    }
  };

  const provider = new LocalWhisperAsrProvider({
    transcriber,
    vad: {
      frameMs: 20,
      windowMs: 100,
      overlapMs: 50,
      silenceTimeoutMs: 100,
      maxSegmentMs: 2_000
    }
  });
  const frames: TranscriptUpdateEvent[] = [];
  provider.onTranscript((frame) => frames.push(frame));

  await provider.start({
    domainContext: "Live Presenter bilingual pitch",
    glossaryBias: ["cold-start", "RouterProvider"],
    languageHint: "auto"
  });

  // Pure silence never invokes the Whisper transcriber (prevents hallucinations).
  provider.pushAudioChunk(silence(300));
  await provider.flush();
  assert.equal(requests.length, 0);

  // Voiced speech (150 ms) produces overlapping windows + finalization on flush.
  provider.pushAudioChunk(voiced(150));
  await provider.flush();

  assert.equal(requests.length, 2);
  assert.equal(requests[0]?.languageHint, "auto");
  assert.equal(
    requests[0]?.initialPrompt,
    buildWhisperDomainPrompt("Live Presenter bilingual pitch", ["cold-start", "RouterProvider"])
  );
  assert.equal(requests[0]?.isSegmentFinal, false);
  assert.equal(requests[1]?.isSegmentFinal, true);

  assert.deepEqual(frames, [
    {
      type: "TRANSCRIPT_UPDATE",
      segment_id: "whisper_001",
      text: "veamos los",
      is_final: false,
      language: "es"
    },
    {
      type: "TRANSCRIPT_UPDATE",
      segment_id: "whisper_001",
      text: "veamos los números",
      is_final: true,
      language: "es"
    }
  ]);

  await provider.stop();
});

test("LocalWhisperAsrProvider reports degraded status on transcriber errors and rejects legacy VAD chunks", async () => {
  const statuses: AsrProviderStatus[] = [];
  const failingProvider = new LocalWhisperAsrProvider({
    transcriber: {
      async transcribeWindow() {
        throw new Error("local worker unreachable");
      }
    },
    vad: { frameMs: 20, windowMs: 40, overlapMs: 20, silenceTimeoutMs: 60, maxSegmentMs: 1_000 }
  });
  failingProvider.onStatus((status) => statuses.push(status));

  await failingProvider.start({
    domainContext: "Pitch",
    glossaryBias: [],
    languageHint: "auto"
  });
  failingProvider.pushAudioChunk(voiced(60));
  await failingProvider.flush();

  assert.equal(statuses.at(-1)?.state, "degraded");
  assert.match(statuses.at(-1)?.reason ?? "", /local worker unreachable/);

  assert.throws(
    () =>
      new LocalWhisperAsrProvider({
        transcriber: { async transcribeWindow() { return { text: "" }; } },
        vad: { maxSegmentMs: 20_000 }
      }),
    /20000 ms/
  );
});
