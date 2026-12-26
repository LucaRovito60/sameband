import { identity, inverse, type Matrix } from './matrix';

/**
 * Multiuser detectors. Each one maps the matched-filter outputs
 * y = R A b + z  to decisions in {-1, +1}.
 */
export type Detector = (y: Float64Array, decisions: Int8Array) => void;

export type LinearKind = 'mf' | 'decorrelator' | 'mmse';
export type DetectorKind = LinearKind | 'sic' | 'ml';

/** Exhaustive search visits 2^K bit vectors: beyond this it is too slow to be useful. */
export const ML_MAX_USERS = 10;

const sign = (x: number): -1 | 1 => (x >= 0 ? 1 : -1);

/** Matrix M of the linear detector sgn(M y). Throws SingularMatrixError if R^-1 does not exist. */
export function linearDetectorMatrix(
  kind: LinearKind,
  r: Matrix,
  amplitudes: ArrayLike<number>,
  sigma: number,
): Matrix {
  if (kind === 'mf') return identity(r.rows);
  if (kind === 'decorrelator') return inverse(r);
  // MMSE: (R + sigma^2 A^-2)^-1
  const loaded = { ...r, data: Float64Array.from(r.data) };
  for (let k = 0; k < r.rows; k++) {
    loaded.data[k * r.cols + k] += (sigma / amplitudes[k]) ** 2;
  }
  return inverse(loaded);
}

/** Soft outputs M y of a linear detector. */
export function applyLinear(m: Matrix, y: Float64Array, out: Float64Array): Float64Array {
  for (let k = 0; k < m.rows; k++) {
    let sum = 0;
    for (let j = 0; j < m.cols; j++) sum += m.data[k * m.cols + j] * y[j];
    out[k] = sum;
  }
  return out;
}

export function linearDetector(m: Matrix): Detector {
  const soft = new Float64Array(m.rows);
  return (y, decisions) => {
    applyLinear(m, y, soft);
    for (let k = 0; k < soft.length; k++) decisions[k] = sign(soft[k]);
  };
}

/**
 * Successive interference cancellation: from the strongest user to the weakest,
 * decide b_k, rebuild A_k b_k rho_jk and subtract it from every other output.
 * `soft`, if given, receives the output each decision was taken on.
 */
export function sicDetector(
  r: Matrix,
  amplitudes: ArrayLike<number>,
  soft?: Float64Array,
): Detector {
  const nUsers = r.rows;
  const order = Array.from({ length: nUsers }, (_, k) => k).sort(
    (a, b) => amplitudes[b] - amplitudes[a] || a - b,
  );
  const residual = new Float64Array(nUsers);
  return (y, decisions) => {
    residual.set(y);
    for (const k of order) {
      if (soft) soft[k] = residual[k];
      decisions[k] = sign(residual[k]);
      const step = amplitudes[k] * decisions[k];
      for (let j = 0; j < nUsers; j++) residual[j] -= step * r.data[j * nUsers + k];
    }
  };
}

/**
 * Optimal (jointly maximum-likelihood) detector:  argmax_b  2 b^T A y - b^T A R A b.
 * The quadratic term does not depend on y, so it is tabulated once for all 2^K
 * candidates. Candidate c has b_k = +1 when bit k of c is set.
 */
export function mlDetector(r: Matrix, amplitudes: ArrayLike<number>): Detector {
  const nUsers = r.rows;
  if (nUsers > ML_MAX_USERS) {
    throw new RangeError(`The optimal detector is limited to ${ML_MAX_USERS} users`);
  }
  const size = 2 ** nUsers;
  const energy = new Float64Array(size);
  for (let c = 0; c < size; c++) {
    let sum = 0;
    for (let j = 0; j < nUsers; j++) {
      for (let k = 0; k < nUsers; k++) {
        const agree = ((c >> j) & 1) === ((c >> k) & 1) ? 1 : -1;
        sum += agree * amplitudes[j] * amplitudes[k] * r.data[j * nUsers + k];
      }
    }
    energy[c] = sum;
  }
  const linear = new Float64Array(size);
  return (y, decisions) => {
    // linear[c] = 2 b^T A y, built one user at a time.
    let base = 0;
    for (let k = 0; k < nUsers; k++) base -= 2 * amplitudes[k] * y[k];
    linear[0] = base;
    for (let k = 0, half = 1; k < nUsers; k++, half *= 2) {
      const step = 4 * amplitudes[k] * y[k];
      for (let c = 0; c < half; c++) linear[half + c] = linear[c] + step;
    }
    let best = 0;
    let bestMetric = -Infinity;
    for (let c = 0; c < size; c++) {
      const metric = linear[c] - energy[c];
      if (metric > bestMetric) {
        bestMetric = metric;
        best = c;
      }
    }
    for (let k = 0; k < nUsers; k++) decisions[k] = (best >> k) & 1 ? 1 : -1;
  };
}

export function createDetector(
  kind: DetectorKind,
  r: Matrix,
  amplitudes: ArrayLike<number>,
  sigma: number,
): Detector {
  switch (kind) {
    case 'sic':
      return sicDetector(r, amplitudes);
    case 'ml':
      return mlDetector(r, amplitudes);
    default:
      return linearDetector(linearDetectorMatrix(kind, r, amplitudes, sigma));
  }
}
