import { PCM_BYTES_PER_SAMPLE, PCM_CHANNEL_COUNT, PCM_SAMPLE_RATE_HZ } from "./pcm.js";

const WAV_PCM_AUDIO_FORMAT = 1;
const WAV_BITS_PER_SAMPLE = 16;

export interface DecodedWavPcm16 {
  readonly samples: Int16Array;
  readonly sampleRate: typeof PCM_SAMPLE_RATE_HZ;
  readonly channels: typeof PCM_CHANNEL_COUNT;
  readonly durationMs: number;
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  let out = "";
  for (let index = 0; index < length; index += 1) {
    out += String.fromCharCode(bytes[offset + index] ?? 0);
  }
  return out;
}

function writeAscii(bytes: Uint8Array, offset: number, text: string): void {
  for (let index = 0; index < text.length; index += 1) {
    bytes[offset + index] = text.charCodeAt(index) & 0xff;
  }
}

/**
 * Decodes a standard RIFF/WAVE PCM16 mono 16 kHz buffer without external
 * dependencies. Extra RIFF chunks (e.g. `JUNK`, `LIST`) are skipped safely.
 */
export function decodeWavPcm16Mono(bytes: Uint8Array): DecodedWavPcm16 {
  if (bytes.byteLength < 44) {
    throw new Error("Invalid WAV: buffer shorter than minimum 44-byte header");
  }
  if (readAscii(bytes, 0, 4) !== "RIFF" || readAscii(bytes, 8, 4) !== "WAVE") {
    throw new Error("Invalid WAV: missing RIFF/WAVE header");
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let foundFmt = false;
  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset: number | undefined;
  let dataSize = 0;

  let offset = 12;
  while (offset + 8 <= bytes.byteLength) {
    const chunkId = readAscii(bytes, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    const bodyStart = offset + 8;
    const bodyEnd = bodyStart + chunkSize;
    if (bodyEnd > bytes.byteLength) {
      throw new Error(`Invalid WAV: chunk "${chunkId}" extends past end of buffer`);
    }

    if (chunkId === "fmt ") {
      if (chunkSize < 16) {
        throw new Error("Invalid WAV: fmt chunk shorter than 16 bytes");
      }
      audioFormat = view.getUint16(bodyStart, true);
      channels = view.getUint16(bodyStart + 2, true);
      sampleRate = view.getUint32(bodyStart + 4, true);
      bitsPerSample = view.getUint16(bodyStart + 14, true);
      foundFmt = true;
    } else if (chunkId === "data") {
      dataOffset = bodyStart;
      dataSize = chunkSize;
      break;
    }

    // RIFF chunks are padded to even byte boundaries.
    offset = bodyEnd + (chunkSize % 2);
  }

  if (!foundFmt) {
    throw new Error("Invalid WAV: missing fmt chunk");
  }
  if (audioFormat !== WAV_PCM_AUDIO_FORMAT) {
    throw new Error(`Unsupported WAV audio format ${audioFormat}; expected PCM (1)`);
  }
  if (channels !== PCM_CHANNEL_COUNT) {
    throw new Error(`Unsupported WAV channel count ${channels}; expected mono (1)`);
  }
  if (sampleRate !== PCM_SAMPLE_RATE_HZ) {
    throw new Error(`Unsupported WAV sample rate ${sampleRate} Hz; expected 16000 Hz`);
  }
  if (bitsPerSample !== WAV_BITS_PER_SAMPLE) {
    throw new Error(`Unsupported WAV bit depth ${bitsPerSample}; expected 16-bit PCM`);
  }
  if (dataOffset === undefined) {
    throw new Error("Invalid WAV: missing data chunk");
  }
  if (dataSize % PCM_BYTES_PER_SAMPLE !== 0) {
    throw new Error("Invalid WAV: data chunk byte length is not aligned to 16-bit samples");
  }

  const sampleCount = dataSize / PCM_BYTES_PER_SAMPLE;
  const samples = new Int16Array(sampleCount);
  for (let index = 0; index < sampleCount; index += 1) {
    samples[index] = view.getInt16(dataOffset + index * PCM_BYTES_PER_SAMPLE, true);
  }

  return {
    samples,
    sampleRate: PCM_SAMPLE_RATE_HZ,
    channels: PCM_CHANNEL_COUNT,
    durationMs: (sampleCount / PCM_SAMPLE_RATE_HZ) * 1000
  };
}

/**
 * Encodes signed PCM16 mono samples into a standard 44-byte header RIFF/WAVE
 * buffer (16 kHz by default). Useful for deterministic in-memory tests and
 * offline smoke runs.
 */
export function encodeWavPcm16Mono(
  samples: Int16Array,
  sampleRateHz: number = PCM_SAMPLE_RATE_HZ
): Uint8Array {
  if (!Number.isInteger(sampleRateHz) || sampleRateHz <= 0) {
    throw new RangeError("sampleRateHz must be a positive integer");
  }
  const dataBytes = samples.length * PCM_BYTES_PER_SAMPLE;
  const buffer = new Uint8Array(44 + dataBytes);
  const view = new DataView(buffer.buffer);

  writeAscii(buffer, 0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(buffer, 8, "WAVE");
  writeAscii(buffer, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, WAV_PCM_AUDIO_FORMAT, true);
  view.setUint16(22, PCM_CHANNEL_COUNT, true);
  view.setUint32(24, sampleRateHz, true);
  view.setUint32(28, sampleRateHz * PCM_CHANNEL_COUNT * PCM_BYTES_PER_SAMPLE, true);
  view.setUint16(32, PCM_CHANNEL_COUNT * PCM_BYTES_PER_SAMPLE, true);
  view.setUint16(34, WAV_BITS_PER_SAMPLE, true);
  writeAscii(buffer, 36, "data");
  view.setUint32(40, dataBytes, true);

  for (let index = 0; index < samples.length; index += 1) {
    view.setInt16(44 + index * PCM_BYTES_PER_SAMPLE, samples[index] ?? 0, true);
  }
  return buffer;
}
