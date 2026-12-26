import type { Matrix } from './matrix';
import type { Rng } from './rng';

/** One bit interval of  r = S A b + n. Writes r and returns it. */
export function receive(
  s: Matrix,
  amplitudes: ArrayLike<number>,
  bits: ArrayLike<number>,
  sigma: number,
  rng: Rng,
  r: Float64Array = new Float64Array(s.rows),
): Float64Array {
  const { rows: nChips, cols: nUsers, data } = s;
  for (let i = 0; i < nChips; i++) {
    let sum = 0;
    for (let k = 0; k < nUsers; k++) sum += data[i * nUsers + k] * amplitudes[k] * bits[k];
    r[i] = sum + sigma * rng.gaussian();
  }
  return r;
}

/** Matched-filter bank  y = S^T r. Writes y and returns it. */
export function matchedFilterBank(
  s: Matrix,
  r: Float64Array,
  y: Float64Array = new Float64Array(s.cols),
): Float64Array {
  const { rows: nChips, cols: nUsers, data } = s;
  y.fill(0);
  for (let i = 0; i < nChips; i++) {
    for (let k = 0; k < nUsers; k++) y[k] += data[i * nUsers + k] * r[i];
  }
  return y;
}

export function drawBits(rng: Rng, bits: Int8Array): Int8Array {
  for (let k = 0; k < bits.length; k++) bits[k] = rng.bit();
  return bits;
}
