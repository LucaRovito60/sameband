import type { Peak, Samples } from './acquisition';
import { samplesPerPeriod } from './acquisition';
import { CHIP_RATE_HZ, CODE_LENGTH, L1_HZ } from './cacode';

/** Carrier and code of one satellite at the first sample of the recording. */
export interface Lock {
  dopplerHz: number;
  /** Chips from the first sample to the start of a code period. */
  startChips: number;
}

interface Window {
  first: number;
  length: number;
}

/**
 * Correlation of one stretch of signal with the code, shifted by `offsets`
 * chips. The Doppler shift stretches the code as well as the carrier.
 */
export function correlate(
  x: Samples,
  code: Int8Array,
  { dopplerHz, startChips }: Lock,
  { first, length }: Window,
  offsets: readonly number[],
  phase = 0,
): { re: number; im: number }[] {
  const out = offsets.map(() => ({ re: 0, im: 0 }));
  const step = (CHIP_RATE_HZ * (1 + dopplerHz / L1_HZ)) / x.sampleRateHz;
  const turn = (-2 * Math.PI * dopplerHz) / x.sampleRateHz;
  const cosStep = Math.cos(turn);
  const sinStep = Math.sin(turn);
  let c = Math.cos(turn * first - phase);
  let s = Math.sin(turn * first - phase);
  const base = (((first * step - startChips) % CODE_LENGTH) + CODE_LENGTH) % CODE_LENGTH;
  for (let i = 0; i < length; i++) {
    const xr = x.re[first + i];
    const xi = x.im[first + i];
    const re = xr * c - xi * s;
    const im = xr * s + xi * c;
    const chips = base + i * step;
    for (let k = 0; k < offsets.length; k++) {
      let at = Math.floor(chips + offsets[k]) % CODE_LENGTH;
      if (at < 0) at += CODE_LENGTH;
      const chip = code[at];
      out[k].re += chip * re;
      out[k].im += chip * im;
    }
    const next = c * cosStep - s * sinStep;
    s = c * sinStep + s * cosStep;
    c = next;
  }
  return out;
}

/** Doppler shift left in the correlations: squaring removes the data bits. */
function residualDoppler(prompt: { re: number; im: number }[]): number {
  const square = prompt.map(({ re, im }) => ({ re: re * re - im * im, im: 2 * re * im }));
  const strength = (f: number) => {
    let re = 0;
    let im = 0;
    square.forEach((v, k) => {
      const a = -4 * Math.PI * f * k * 1e-3;
      re += v.re * Math.cos(a) - v.im * Math.sin(a);
      im += v.re * Math.sin(a) + v.im * Math.cos(a);
    });
    return re * re + im * im;
  };
  let best = 0;
  let range = 250;
  // Each pass looks ten times closer around the best of the pass before.
  for (let step = Math.min(2, 100 / prompt.length); step > 1e-3; step /= 10) {
    const centre = best;
    let top = -1;
    for (let f = centre - range; f <= centre + range; f += step) {
      const p = strength(f);
      if (p > top) {
        top = p;
        best = f;
      }
    }
    range = 2 * step;
  }
  return best;
}

/** Sharpens the result of a search: Doppler to a fraction of a hertz, delay to a hundredth of a chip. */
export function refine(x: Samples, code: Int8Array, peak: Peak, maxPeriods = Infinity): Lock {
  const n = samplesPerPeriod(x.sampleRateHz);
  const first = peak.codePhaseSamples;
  const periods = Math.min(maxPeriods, Math.floor((x.re.length - first) / n));
  let lock: Lock = {
    dopplerHz: peak.dopplerHz,
    startChips: (peak.codePhaseSamples / x.sampleRateHz) * CHIP_RATE_HZ,
  };
  const windows = Array.from({ length: periods }, (_, p) => ({ first: first + p * n, length: n }));
  for (let pass = 0; pass < 3; pass++) {
    const prompt = windows.map((w) => correlate(x, code, lock, w, [0])[0]);
    lock = { ...lock, dopplerHz: lock.dopplerHz + residualDoppler(prompt) };
    // The delay is where a replica half a chip early and one half a chip late agree.
    let low = -0.6;
    let high = 0.6;
    while (high - low > 1e-4) {
      const middle = (low + high) / 2;
      let difference = 0;
      for (const w of windows) {
        const [early, late] = correlate(x, code, lock, w, [0.5 - middle, -0.5 - middle]);
        difference += early.re ** 2 + early.im ** 2 - late.re ** 2 - late.im ** 2;
      }
      if (difference > 0) high = middle;
      else low = middle;
    }
    lock = { ...lock, startChips: lock.startChips + (low + high) / 2 };
  }
  return { ...lock, startChips: ((lock.startChips % CODE_LENGTH) + CODE_LENGTH) % CODE_LENGTH };
}
