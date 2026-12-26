import type { Matrix } from './matrix';
import type { Rng } from './rng';

/**
 * Narrowband jammer: a tone with one sample per chip and a random phase in every bit,
 *   j_i = sqrt(2 J) cos(2 pi f i / N + theta).
 */
export interface Jammer {
  /** Mean power J of one chip sample. */
  power: number;
  /** Frequency f in cycles per bit, from 0 to N/2. */
  frequency: number;
}

/** |sum_i w_i e^(-j 2 pi f i / N)|^2: how much of the tone the filter w lets through. */
export function toneResponse(w: ArrayLike<number>, frequency: number): number {
  let re = 0;
  let im = 0;
  for (let i = 0; i < w.length; i++) {
    const phase = (2 * Math.PI * frequency * i) / w.length;
    re += w[i] * Math.cos(phase);
    im -= w[i] * Math.sin(phase);
  }
  return re * re + im * im;
}

/** The filter output is this times cos(theta'), with theta' uniform. */
export function jammerSwing(jammer: Jammer, w: ArrayLike<number>): number {
  return Math.sqrt(2 * jammer.power * toneResponse(w, jammer.frequency));
}

/**
 * Processing gain in dB: signal-to-jammer ratio after despreading over the ratio
 * before it. For a unit-norm code it is N / |C(f)|^2. Over the N frequencies
 * k/T, |C|^2 averages to 1, which gives the textbook 10 log10 N.
 */
export function processingGainDb(code: ArrayLike<number>, frequency: number): number {
  return 10 * Math.log10(code.length / toneResponse(code, frequency));
}

/** Returns a function that adds one bit interval of the jammer to r. */
export function jammerSource(jammer: Jammer, nChips: number): (r: Float64Array, rng: Rng) => void {
  const peak = Math.sqrt(2 * jammer.power);
  const angle = (i: number) => (2 * Math.PI * jammer.frequency * i) / nChips;
  const cos = Float64Array.from({ length: nChips }, (_, i) => peak * Math.cos(angle(i)));
  const sin = Float64Array.from({ length: nChips }, (_, i) => peak * Math.sin(angle(i)));
  return (r, rng) => {
    // A uniform phase as a random point on the unit circle.
    let u: number, v: number, s: number;
    do {
      u = 2 * rng.uniform() - 1;
      v = 2 * rng.uniform() - 1;
      s = u * u + v * v;
    } while (s >= 1 || s === 0);
    const scale = 1 / Math.sqrt(s);
    for (let i = 0; i < nChips; i++) r[i] += (cos[i] * u - sin[i] * v) * scale;
  };
}

/** w = S m: the chip-level filter of a detector that combines the matched filters with weights m. */
export function chipFilter(s: Matrix, m: ArrayLike<number>): Float64Array {
  const w = new Float64Array(s.rows);
  for (let i = 0; i < s.rows; i++) {
    for (let k = 0; k < s.cols; k++) w[i] += s.data[i * s.cols + k] * m[k];
  }
  return w;
}
