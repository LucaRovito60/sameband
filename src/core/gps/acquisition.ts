import { CODE_LENGTH } from './cacode';
import { Fft } from './fft';

/** Complex baseband samples. */
export interface Samples {
  re: Float32Array;
  im: Float32Array;
  sampleRateHz: number;
}

export interface Peak {
  dopplerHz: number;
  /** Where a code period starts, in samples from the start of the recording. */
  codePhaseSamples: number;
  /** Highest value over the median of the same row: how far it stands out. */
  peakToMedianDb: number;
}

export interface SearchOptions {
  /** Milliseconds of signal added up. */
  periods: number;
  maxDopplerHz: number;
}

export const DOPPLER_STEP_HZ = 250;
/** A satellite is declared found this far above the best of the unused codes. */
export const MARGIN_DB = 3;

export const DEFAULT_SEARCH: SearchOptions = { periods: 10, maxDopplerHz: 6000 };

export function samplesPerPeriod(sampleRateHz: number): number {
  const n = sampleRateHz / 1000;
  if (!Number.isInteger(n)) throw new RangeError('The sample rate must be a multiple of 1000 Hz');
  return n;
}

/** Moves the k-th smallest value to place k, smaller ones before it. */
function select(v: Float64Array, k: number): number {
  let low = 0;
  let high = v.length - 1;
  while (low < high) {
    const pivot = v[(low + high) >> 1];
    let i = low;
    let j = high;
    while (i <= j) {
      while (v[i] < pivot) i++;
      while (v[j] > pivot) j--;
      if (i <= j) {
        const tmp = v[i];
        v[i++] = v[j];
        v[j--] = tmp;
      }
    }
    if (k <= j) high = j;
    else if (k >= i) low = i;
    else break;
  }
  return v[k];
}

export function median(values: Float64Array): number {
  const v = values.slice();
  const half = v.length >> 1;
  const upper = select(v, half);
  if (v.length % 2) return upper;
  let lower = -Infinity;
  for (let i = 0; i < half; i++) lower = Math.max(lower, v[i]);
  return (lower + upper) / 2;
}

/**
 * Looks for a code at every delay and Doppler shift. For each shift, the
 * correlation with all delays comes from one FFT; its squared magnitude is
 * added over the code periods, so that the unknown data bits do no harm.
 */
export class Acquisition {
  readonly size: number;
  readonly dopplers: number[];
  private readonly fft: Fft;
  private readonly periods: number;
  /** Spectra of every period, for each fraction of a bin; whole bins are a shift of the spectrum. */
  private readonly spectraRe: Float32Array[] = [];
  private readonly spectraIm: Float32Array[] = [];
  private readonly workRe: Float64Array;
  private readonly workIm: Float64Array;

  constructor(samples: Samples, options: SearchOptions = DEFAULT_SEARCH, firstPeriod = 0) {
    const n = samplesPerPeriod(samples.sampleRateHz);
    this.size = n;
    this.periods = options.periods;
    if (samples.re.length < (firstPeriod + options.periods) * n) {
      throw new RangeError('The recording is too short');
    }
    this.fft = new Fft(n);
    this.workRe = new Float64Array(n);
    this.workIm = new Float64Array(n);
    const steps = Math.round(options.maxDopplerHz / DOPPLER_STEP_HZ);
    this.dopplers = Array.from({ length: 2 * steps + 1 }, (_, i) => (i - steps) * DOPPLER_STEP_HZ);

    const fractions = 1000 / DOPPLER_STEP_HZ;
    for (let f = 0; f < fractions; f++) {
      for (let p = 0; p < options.periods; p++) {
        const from = (firstPeriod + p) * n;
        for (let i = 0; i < n; i++) {
          const angle = (-2 * Math.PI * f * i) / (fractions * n);
          const c = Math.cos(angle);
          const s = Math.sin(angle);
          const re = samples.re[from + i];
          const im = samples.im[from + i];
          this.workRe[i] = re * c - im * s;
          this.workIm[i] = re * s + im * c;
        }
        this.fft.forward(this.workRe, this.workIm);
        this.spectraRe.push(Float32Array.from(this.workRe));
        this.spectraIm.push(Float32Array.from(this.workIm));
      }
    }
  }

  /** Spectrum of the code, sampled like the recording. */
  private codeSpectrum(code: Int8Array): { re: Float64Array; im: Float64Array } {
    const n = this.size;
    const re = new Float64Array(n);
    const im = new Float64Array(n);
    for (let i = 0; i < n; i++) re[i] = code[Math.floor((i * CODE_LENGTH) / n) % CODE_LENGTH];
    this.fft.forward(re, im);
    return { re, im };
  }

  /** Adds |correlation|^2 of one period, at every delay, to `sum`. */
  private addPeriod(
    code: { re: Float64Array; im: Float64Array },
    dopplerHz: number,
    period: number,
    sum: Float64Array,
  ): void {
    const n = this.size;
    const steps = Math.round(dopplerHz / DOPPLER_STEP_HZ);
    const fractions = 1000 / DOPPLER_STEP_HZ;
    const bins = Math.floor(steps / fractions);
    const row = (steps - bins * fractions) * this.periods + period;
    const xr = this.spectraRe[row];
    const xi = this.spectraIm[row];
    const { workRe, workIm } = this;
    let at = ((bins % n) + n) % n;
    // The conjugate goes through a forward transform: same magnitude as the inverse one.
    for (let i = 0; i < n; i++) {
      workRe[i] = xr[at] * code.re[i] + xi[at] * code.im[i];
      workIm[i] = xr[at] * code.im[i] - xi[at] * code.re[i];
      if (++at === n) at = 0;
    }
    this.fft.forward(workRe, workIm);
    const scale = 1 / (n * n);
    for (let i = 0; i < n; i++) {
      sum[i] += (workRe[i] * workRe[i] + workIm[i] * workIm[i]) * scale;
    }
  }

  /** `onRow` sees the whole grid, one Doppler shift at a time. */
  search(code: Int8Array, onRow?: (sum: Float64Array, row: number) => void): Peak {
    const spectrum = this.codeSpectrum(code);
    let best = -1;
    let result: Peak = { dopplerHz: 0, codePhaseSamples: 0, peakToMedianDb: 0 };
    for (const [row, dopplerHz] of this.dopplers.entries()) {
      const sum = new Float64Array(this.size);
      for (let p = 0; p < this.periods; p++) this.addPeriod(spectrum, dopplerHz, p, sum);
      onRow?.(sum, row);
      let top = 0;
      for (let i = 1; i < sum.length; i++) if (sum[i] > sum[top]) top = i;
      const ratio = sum[top] / median(sum);
      if (ratio > best) {
        best = ratio;
        result = { dopplerHz, codePhaseSamples: top, peakToMedianDb: 10 * Math.log10(ratio) };
      }
    }
    return result;
  }

  /** What the search adds up at one Doppler shift, period by period: row p holds periods 0 to p. */
  growth(code: Int8Array, dopplerHz: number): Float64Array[] {
    const spectrum = this.codeSpectrum(code);
    const sum = new Float64Array(this.size);
    return Array.from({ length: this.periods }, (_, p) => {
      this.addPeriod(spectrum, dopplerHz, p, sum);
      return sum.slice();
    });
  }
}
