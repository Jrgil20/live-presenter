import assert from "node:assert/strict";
import { test } from "node:test";

import {
  GoogleCloudSttV2AsrProvider,
  MAX_GOOGLE_STT_V2_AUDIO_REQUEST_BYTES
} from "../src/index.js";
import type {
  AsrProviderStatus,
  GoogleSttV2Stream,
  GoogleSttV2StreamFactory,
  GoogleSttV2StreamOpenRequest,
  TranscriptUpdateEvent
} from "../src/index.js";

type ResponseListener = (response: unknown) => void;
type ErrorListener = (error: Error) => void;

class FakeGoogleSttStream implements GoogleSttV2Stream {
  readonly writes: Uint8Array[] = [];
  closed = false;
  private readonly responseListeners = new Set<ResponseListener>();
  private readonly errorListeners = new Set<ErrorListener>();

  writeAudio(pcm16LittleEndian: Uint8Array): void {
    this.writes.push(new Uint8Array(pcm16LittleEndian));
  }

  close(): void {
    this.closed = true;
  }

  onResponse(listener: ResponseListener): () => void {
    this.responseListeners.add(listener);
    return () => {
      this.responseListeners.delete(listener);
    };
  }

  onError(listener: ErrorListener): () => void {
    this.errorListeners.add(listener);
    return () => {
      this.errorListeners.delete(listener);
    };
  }

  emitResponse(response: unknown): void {
    for (const listener of [...this.responseListeners]) {
      listener(response);
    }
  }

  emitError(error: Error): void {
    for (const listener of [...this.errorListeners]) {
      listener(error);
    }
  }
}

test("GoogleCloudSttV2AsrProvider maps chirp_3 config, splits audio and reconciles partial/final segments", async () => {
  const stream = new FakeGoogleSttStream();
  const requests: GoogleSttV2StreamOpenRequest[] = [];
  const factory: GoogleSttV2StreamFactory = (request) => {
    requests.push(request);
    return stream;
  };
  const provider = new GoogleCloudSttV2AsrProvider({
    projectId: "demo-project",
    region: "us",
    streamFactory: factory
  });
  const statuses: AsrProviderStatus[] = [];
  const frames: TranscriptUpdateEvent[] = [];
  provider.onStatus((status) => statuses.push(status));
  provider.onTranscript((frame) => frames.push(frame));

  await provider.start({
    domainContext: "  Pitch técnico de Live Presenter  ",
    glossaryBias: ["Chad: República del Chad", "cold-start", "cold-start", "  "],
    languageHint: "auto"
  });

  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0], {
    projectId: "demo-project",
    region: "us",
    recognizer: "projects/demo-project/locations/us/recognizers/_",
    apiEndpoint: "us-speech.googleapis.com",
    model: "chirp_3",
    languageCodes: ["auto"],
    domainContext: "Pitch técnico de Live Presenter",
    adaptationPhrases: ["Chad: República del Chad", "cold-start"],
    interimResults: true,
    endpointingSensitivity: "STANDARD"
  });
  assert.deepEqual(statuses, [{ state: "connecting" }, { state: "listening" }]);
  assert.deepEqual(provider.getStartOptions(), {
    domainContext: "  Pitch técnico de Live Presenter  ",
    glossaryBias: ["Chad: República del Chad", "cold-start", "cold-start", "  "],
    languageHint: "auto"
  });

  provider.pushAudioChunk(Int16Array.from([1, -1]));
  assert.deepEqual(Array.from(stream.writes[0] ?? []), [1, 0, 255, 255]);

  provider.pushAudioChunk(new Int16Array(10_000));
  assert.deepEqual(
    stream.writes.map((chunk) => chunk.length),
    [4, MAX_GOOGLE_STT_V2_AUDIO_REQUEST_BYTES, 4_000]
  );
  assert.ok(stream.writes.every((chunk) => chunk.length <= MAX_GOOGLE_STT_V2_AUDIO_REQUEST_BYTES));

  stream.emitResponse({
    results: [
      {
        alternatives: [{ transcript: "veamos" }],
        is_final: false,
        language_code: "es-ES"
      }
    ]
  });
  stream.emitResponse({
    results: [
      {
        alternatives: [{ transcript: "veamos los números" }],
        isFinal: true,
        languageCode: "es-ES"
      }
    ]
  });
  stream.emitResponse({
    results: [
      {
        alternatives: [{ transcript: "next point" }],
        is_final: false,
        language_code: "en-US"
      }
    ]
  });

  assert.deepEqual(frames, [
    {
      type: "TRANSCRIPT_UPDATE",
      segment_id: "gstt_001",
      text: "veamos",
      is_final: false,
      language: "es-ES"
    },
    {
      type: "TRANSCRIPT_UPDATE",
      segment_id: "gstt_001",
      text: "veamos los números",
      is_final: true,
      language: "es-ES"
    },
    {
      type: "TRANSCRIPT_UPDATE",
      segment_id: "gstt_002",
      text: "next point",
      is_final: false,
      language: "en-US"
    }
  ]);

  await provider.stop();
  assert.equal(stream.closed, true);
  assert.deepEqual(statuses.at(-1), { state: "stopped" });
});

test("GoogleCloudSttV2AsrProvider maps language hints and reports stream/factory failures as degraded", async () => {
  const stream = new FakeGoogleSttStream();
  const requests: GoogleSttV2StreamOpenRequest[] = [];
  const provider = new GoogleCloudSttV2AsrProvider({
    projectId: "demo-project",
    region: "eu",
    endpointingSensitivity: "SHORT",
    streamFactory: (request) => {
      requests.push(request);
      return Promise.resolve(stream);
    }
  });
  const statuses: AsrProviderStatus[] = [];
  provider.onStatus((status) => statuses.push(status));

  await provider.start({
    domainContext: "Pitch técnico",
    glossaryBias: [],
    languageHint: "en"
  });
  assert.deepEqual(requests[0]?.languageCodes, ["en-US"]);
  assert.equal(requests[0]?.apiEndpoint, "eu-speech.googleapis.com");
  assert.equal(requests[0]?.endpointingSensitivity, "SHORT");
  await provider.stop();

  await provider.start({
    domainContext: "Pitch técnico",
    glossaryBias: [],
    languageHint: "es"
  });
  assert.deepEqual(requests[1]?.languageCodes, ["es-ES"]);
  stream.emitError(new Error("quota exceeded"));
  assert.equal(statuses.at(-1)?.state, "degraded");
  assert.match(statuses.at(-1)?.reason ?? "", /quota exceeded/);
  assert.equal(stream.closed, true);
  assert.throws(
    () => provider.pushAudioChunk(Int16Array.from([1])),
    /not listening/
  );

  const failing = new GoogleCloudSttV2AsrProvider({
    projectId: "demo-project",
    streamFactory: () => Promise.reject(new Error("grpc proxy unavailable"))
  });
  const failingStatuses: AsrProviderStatus[] = [];
  failing.onStatus((status) => failingStatuses.push(status));
  await assert.rejects(
    failing.start({ domainContext: "Pitch", glossaryBias: [], languageHint: "auto" }),
    /grpc proxy unavailable/
  );
  assert.equal(failingStatuses.at(-1)?.state, "degraded");
  assert.throws(
    () =>
      new GoogleCloudSttV2AsrProvider({
        projectId: "   ",
        streamFactory: () => Promise.reject(new Error("unused"))
      }),
    /projectId/
  );
});
