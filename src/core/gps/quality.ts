import { samplesPerPeriod, median, type Samples } from './acquisition';
import { CODE_LENGTH } from './cacode';
import { Fft } from './fft';

/** Lines count from this many times the noise floor: averaged noise stays below it. */
const LINE = 4;
/** The floor is measured this close to the centre, where the codes have most of their power. */
const FLOOR_BAND_HZ = 500e3;

/**
 * Power of steady tones over the noise power that falls in the band of the
 * code (1,023 bins of 1 kHz). A tone leaves a regular pattern in the
 * correlation with some codes, which no amount of averaging removes, so above
 * a certain ratio a tall peak no longer means a satellite. Infinity if there
 * is no noise at all.
 */
export function toneRatio(x: Samples): number {
  const n = samplesPerPeriod(x.sampleRateHz);
  const periods = Math.floor(x.re.length / n);
  const fft = new Fft(n);
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  const power = new Float64Array(n);
  for (let p = 0; p < periods; p++) {
    for (let i = 0; i < n; i++) {
      // A Hann window keeps a tone between two bins from leaking over the others.
      const w = 1 - Math.cos((2 * Math.PI * i) / n);
      re[i] = w * x.re[p * n + i];
      im[i] = w * x.im[p * n + i];
    }
    fft.forward(re, im);
    for (let k = 0; k < n; k++) power[k] += re[k] ** 2 + im[k] ** 2;
  }
  const half = Math.min(FLOOR_BAND_HZ / 1000, Math.floor(n / 2));
  const centre = Float64Array.from({ length: 2 * half }, (_, i) => power[(i - half + n) % n]);
  const floor = median(centre);
  if (!(floor > 0)) return Infinity;
  let lines = 0;
  for (const v of power) if (v > LINE * floor) lines += v - floor;
  return lines / (CODE_LENGTH * floor);
}

/** Above this ratio codes can't be told apart reliably: see docs/THEORY.md for the measurements. */
export const MAX_TONE_RATIO = 1;
/** No sample of a radio recording holds this share of the energy of 10 ms or more. */
const MAX_STRONGEST = 0.1;

export type Fault = 'constant' | 'misread' | 'tone';

/** Reasons not to search a recording, or null. */
export function fault(x: Samples): Fault | null {
  const strongest = strongestSample(x);
  if (Number.isNaN(strongest) || !Number.isFinite(strongest)) {
    return x.re.every((v) => v === 0) && x.im.every((v) => v === 0) ? 'constant' : 'misread';
  }
  if (strongest > MAX_STRONGEST) return 'misread';
  return toneRatio(x) > MAX_TONE_RATIO ? 'tone' : null;
}

/** Share of the energy in the single strongest sample: near 0 for radio, near 1 for misread numbers. */
export function strongestSample(x: Samples): number {
  let top = 0;
  let total = 0;
  for (let i = 0; i < x.re.length; i++) {
    const v = x.re[i] ** 2 + x.im[i] ** 2;
    total += v;
    if (v > top) top = v;
  }
  return total > 0 ? top / total : NaN;
}
