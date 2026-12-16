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

/** Downmixes one or more Float32 channels into a single mono Float32Array. */
export function downmixToMono(channels: readonly Float32Array[]): Float32Array {
  if (channels.length === 0) {
    return new Float32Array(0);
  }
  const first = channels[0];
  if (first === undefined) {
    return new Float32Array(0);
  }
  if (channels.length === 1) {
    return first;
  }
  const length = first.length;
  const mono = new Float32Array(length);
  const channelCount = channels.length;
  for (let index = 0; index < length; index += 1) {
    let sum = 0;
    for (let ch = 0; ch < channelCount; ch += 1) {
      sum += channels[ch]?.[index] ?? 0;
    }
    mono[index] = sum / channelCount;
  }
  return mono;
}

/**
 * Streaming linear resampler that converts arbitrary browser sample rates
 * (e.g. 48 kHz or 44.1 kHz) to 16 kHz mono without chunk-boundary drift.
 */
export class StatefulLinearResampler {
  private totalInputSamples = 0;
  private totalOutputSamples = 0;
  private lastSample = 0;
  private hasLastSample = false;

  constructor(
    readonly inputSampleRateHz: number,
    readonly outputSampleRateHz: number = PCM_SAMPLE_RATE_HZ
  ) {
    if (!Number.isFinite(inputSampleRateHz) || inputSampleRateHz <= 0) {
      throw new RangeError("inputSampleRateHz must be a positive finite number");
    }
    if (!Number.isFinite(outputSampleRateHz) || outputSampleRateHz <= 0) {
      throw new RangeError("outputSampleRateHz must be a positive finite number");
    }
  }

  process(input: Float32Array): Float32Array {
    if (input.length === 0) {
      return new Float32Array(0);
    }
    if (this.inputSampleRateHz === this.outputSampleRateHz) {
      this.totalInputSamples += input.length;
      this.totalOutputSamples += input.length;
      return input;
    }

    const out: number[] = [];
    while (true) {
      const sourcePos =
        (this.totalOutputSamples * this.inputSampleRateHz) / this.outputSampleRateHz -
        this.totalInputSamples;
      if (sourcePos >= input.length) {
        break;
      }
      const idx = Math.floor(sourcePos);
      const frac = sourcePos - idx;
      let sample: number;
      if (idx < 0) {
        const s0 = this.hasLastSample ? this.lastSample : (input[0] ?? 0);
        const s1 = input[0] ?? s0;
        sample = s0 + (s1 - s0) * (1 + frac);
      } else {
        const s0 = input[idx] ?? 0;
        const s1 = idx + 1 < input.length ? (input[idx + 1] ?? s0) : s0;
        sample = s0 + (s1 - s0) * frac;
      }
      out.push(sample);
      this.totalOutputSamples += 1;
    }

    this.totalInputSamples += input.length;
    this.lastSample = input[input.length - 1] ?? 0;
    this.hasLastSample = true;
    return Float32Array.from(out);
  }

  reset(): void {
    this.totalInputSamples = 0;
    this.totalOutputSamples = 0;
    this.lastSample = 0;
    this.hasLastSample = false;
  }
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
