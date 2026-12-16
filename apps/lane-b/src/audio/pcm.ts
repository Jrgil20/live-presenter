export const PCM_SAMPLE_RATE_HZ = 16_000 as const;
export const PCM_CHANNEL_COUNT = 1 as const;
export const PCM_BYTES_PER_SAMPLE = 2 as const;
export const DEFAULT_PCM_FRAME_MS = 20 as const;

export function samplesForDurationMs(
  durationMs: number,
  sampleRateHz: number = PCM_SAMPLE_RATE_HZ
): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    throw new RangeError("durationMs must be a positive finite number");
  }
  if (!Number.isInteger(sampleRateHz) || sampleRateHz <= 0) {
    throw new RangeError("sampleRateHz must be a positive integer");
  }
  return Math.max(1, Math.round((durationMs / 1000) * sampleRateHz));
}

/** Normalized RMS in [0, 1] for signed PCM16 samples. */
export function computeRmsLevel(samples: Int16Array): number {
  if (samples.length === 0) {
    return 0;
  }
  let sumSquares = 0;
  for (let index = 0; index < samples.length; index += 1) {
    const normalized = (samples[index] ?? 0) / 32768;
    sumSquares += normalized * normalized;
  }
  const rms = Math.sqrt(sumSquares / samples.length);
  return Math.min(1, Math.max(0, rms));
}

/** Converts Float32 [-1, 1] audio into signed PCM16 samples. */
export function float32ToPcm16(input: Float32Array): Int16Array {
  const output = new Int16Array(input.length);
  for (let index = 0; index < input.length; index += 1) {
    const clamped = Math.max(-1, Math.min(1, input[index] ?? 0));
    output[index] = Math.round(clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff);
  }
  return output;
}

/**
 * Reassembles arbitrary PCM chunks into fixed-size frames while preserving
 * sample order and leftover samples for the next push.
 */
export class PcmFrameAssembler {
  private remainder: Int16Array = new Int16Array(0);

  constructor(readonly frameSamples: number = samplesForDurationMs(DEFAULT_PCM_FRAME_MS)) {
    if (!Number.isInteger(frameSamples) || frameSamples <= 0) {
      throw new RangeError("frameSamples must be a positive integer");
    }
  }

  get pendingSamples(): number {
    return this.remainder.length;
  }

  push(chunk: Int16Array): Int16Array[] {
    if (chunk.length === 0) {
      return [];
    }
    const combined = new Int16Array(this.remainder.length + chunk.length);
    combined.set(this.remainder, 0);
    combined.set(chunk, this.remainder.length);

    const frameCount = Math.floor(combined.length / this.frameSamples);
    const frames: Int16Array[] = [];
    for (let index = 0; index < frameCount; index += 1) {
      const start = index * this.frameSamples;
      frames.push(combined.slice(start, start + this.frameSamples));
    }
    this.remainder = combined.slice(frameCount * this.frameSamples);
    return frames;
  }

  flush(): Int16Array | undefined {
    if (this.remainder.length === 0) {
      return undefined;
    }
    const remainder = this.remainder;
    this.remainder = new Int16Array(0);
    return remainder;
  }

  reset(): void {
    this.remainder = new Int16Array(0);
  }
}
