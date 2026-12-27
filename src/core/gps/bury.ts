import { Rng } from '../rng';
import { Acquisition, median, samplesPerPeriod, type Samples } from './acquisition';

/** Adds white Gaussian noise until the total power is `noiseDb` higher. */
export function addNoise(x: Samples, noiseDb: number, seed: number): Samples {
  if (noiseDb === 0) return x;
  const n = x.re.length;
  let power = 0;
  for (let i = 0; i < n; i++) power += (x.re[i] ** 2 + x.im[i] ** 2) / n;
  // Half of the added power in each component.
  const sigma = Math.sqrt((power * (10 ** (noiseDb / 10) - 1)) / 2);
  const rng = new Rng(seed);
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    re[i] = x.re[i] + sigma * rng.gaussian();
    im[i] = x.im[i] + sigma * rng.gaussian();
  }
  return { re, im, sampleRateHz: x.sampleRateHz };
}

/** The match of one code at every delay, after adding up some code periods. */
export interface Match {
  levelDb: number;
  /** Delay of the highest point. */
  codePhaseSamples: number;
  /** Heights divided by their median. */
  heights: Float64Array;
}

/** For each code, the match after 1 period, 2 periods and so on, at a known Doppler shift. */
export function matches(
  x: Samples,
  codes: readonly Int8Array[],
  dopplerHz: number,
  periods = Math.floor(x.re.length / samplesPerPeriod(x.sampleRateHz)),
): Match[][] {
  const search = new Acquisition(x, { periods, maxDopplerHz: Math.abs(dopplerHz) });
  return codes.map((code) =>
    search.growth(code, dopplerHz).map((sum) => {
      const middle = median(sum);
      const heights = sum.map((v) => v / middle);
      let top = 0;
      for (let i = 1; i < heights.length; i++) if (heights[i] > heights[top]) top = i;
      return { levelDb: 10 * Math.log10(heights[top]), codePhaseSamples: top, heights };
    }),
  );
}
