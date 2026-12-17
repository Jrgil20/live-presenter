import { computeRmsLevel, samplesForDurationMs } from "../audio/pcm.js";
import { decodeWavPcm16Mono } from "../audio/wav.js";

export const PREFLIGHT_SILENCE_RMS_THRESHOLD = 0.005;
export const PREFLIGHT_RMS_WINDOW_MS = 20;

export interface WavPreflightReport {
  readonly durationMs: number;
  readonly sampleCount: number;
  readonly sampleRate: number;
  readonly channels: number;
  /** Normalized RMS across the whole recording in [0, 1]. */
  readonly averageRms: number;
  /** Maximum normalized RMS across 20 ms windows in [0, 1]. */
  readonly peakRms: number;
  /** Maximum absolute sample level normalized to [0, 1]. */
  readonly peakAmplitude: number;
  readonly clippedSampleCount: number;
  readonly silent: boolean;
  readonly clipped: boolean;
  readonly warnings: readonly string[];
}

/**
 * Validates a PCM16 mono 16 kHz WAV buffer and reports duration, RMS levels and
 * warnings for silence or clipping before spending ASR provider credits (`D-07`).
 *
 * Throws the decoder error when the buffer is not valid PCM16 mono 16 kHz WAV.
 */
export function preflightWavBuffer(bytes: Uint8Array): WavPreflightReport {
  const decoded = decodeWavPcm16Mono(bytes);
  const samples = decoded.samples;
  const sampleCount = samples.length;
  const averageRms = computeRmsLevel(samples);

  let peakRms = 0;
  const windowSamples = samplesForDurationMs(PREFLIGHT_RMS_WINDOW_MS);
  for (let offset = 0; offset < sampleCount; offset += windowSamples) {
    const end = Math.min(sampleCount, offset + windowSamples);
    const windowRms = computeRmsLevel(samples.subarray(offset, end));
    if (windowRms > peakRms) {
      peakRms = windowRms;
    }
  }

  let peakAmplitude = 0;
  let clippedSampleCount = 0;
  for (let index = 0; index < sampleCount; index += 1) {
    const sample = samples[index] ?? 0;
    if (sample === 32_767 || sample === -32_768) {
      clippedSampleCount += 1;
    }
    const amplitude = Math.abs(sample) / 32_768;
    if (amplitude > peakAmplitude) {
      peakAmplitude = amplitude;
    }
  }

  const silent = sampleCount === 0 || averageRms < PREFLIGHT_SILENCE_RMS_THRESHOLD;
  const clipped = clippedSampleCount > 0;
  const warnings: string[] = [];
  if (silent) {
    warnings.push(
      `Audio appears silent (average RMS ${averageRms.toFixed(4)} below ${PREFLIGHT_SILENCE_RMS_THRESHOLD}); check the recording before spending ASR credits.`
    );
  }
  if (clipped) {
    warnings.push(
      `Audio appears clipped (${clippedSampleCount} of ${sampleCount} samples at PCM16 full scale); reduce input gain before spending ASR credits.`
    );
  }

  return {
    durationMs: decoded.durationMs,
    sampleCount,
    sampleRate: decoded.sampleRate,
    channels: decoded.channels,
    averageRms,
    peakRms,
    peakAmplitude,
    clippedSampleCount,
    silent,
    clipped,
    warnings
  };
}
