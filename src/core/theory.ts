import { at, inverse, type Matrix } from './matrix';

/** Complementary error function, relative error below 1e-12 for every x that does not underflow. */
export function erfc(x: number): number {
  if (x < 0) return 2 - erfc(-x);
  const x2 = x * x;
  if (x < 2) {
    // erf(x) = 2/sqrt(pi) e^(-x^2) (x + 2x^3/3 + 4x^5/15 + ...), all terms positive.
    let term = x;
    let sum = x;
    for (let n = 1; term > sum * 1e-17; n++) {
      term *= (2 * x2) / (2 * n + 1);
      sum += term;
    }
    return 1 - (2 / Math.sqrt(Math.PI)) * Math.exp(-x2) * sum;
  }
  if (x > 27.3) return 0;
  // Laplace continued fraction, evaluated from the inside out.
  // Fewer terms are needed as x grows.
  let tail = x;
  for (let n = Math.ceil(12 + 320 / x2); n >= 1; n--) tail = x + n / 2 / tail;
  return Math.exp(-x2) / (Math.sqrt(Math.PI) * tail);
}

/** Gaussian tail probability Q(x) = P(N(0,1) > x). */
export function qFunction(x: number): number {
  return 0.5 * erfc(x / Math.SQRT2);
}

/** Noise standard deviation per chip. Eb = A^2 and N0 = 2 sigma^2. */
export function sigmaFromEbN0Db(ebN0Db: number, amplitude = 1): number {
  return amplitude / Math.sqrt(2 * 10 ** (ebN0Db / 10));
}

/** Eb/N0 in dB of a user with the given received amplitude. */
export function ebN0DbFromSigma(sigma: number, amplitude = 1): number {
  return 10 * Math.log10(amplitude ** 2 / (2 * sigma ** 2));
}

/** BER of a user alone on the channel: the single-user bound. */
export function berSingleUser(amplitude: number, sigma: number): number {
  return qFunction(amplitude / sigma);
}

const PHASES = 512;

/**
 * Exact BER of user k with the linear detector sgn(M y). The output is
 * m_k^T R A b + m_k^T z, with noise variance sigma^2 m_k^T R m_k; the error
 * probability is averaged over the 2^(K-1) equiprobable interfering patterns.
 * A jammer adds `swing` cos(theta) to the output, averaged over a uniform phase.
 */
export function berLinear(
  m: Matrix,
  r: Matrix,
  amplitudes: ArrayLike<number>,
  sigma: number,
  k: number,
  swing = 0,
): number {
  const nUsers = r.rows;
  const gain = new Float64Array(nUsers); // m_k^T R
  for (let j = 0; j < nUsers; j++) {
    for (let i = 0; i < nUsers; i++) gain[j] += at(m, k, i) * at(r, i, j);
  }
  let power = 0;
  for (let j = 0; j < nUsers; j++) power += gain[j] * at(m, k, j);
  const noiseStd = sigma * Math.sqrt(power);

  // Means for every interfering pattern, doubling the list one user at a time.
  const means = new Float64Array(2 ** (nUsers - 1));
  means[0] = gain[k] * amplitudes[k];
  let count = 1;
  for (let j = 0; j < nUsers; j++) {
    if (j === k) continue;
    const swing = gain[j] * amplitudes[j];
    for (let p = 0; p < count; p++) {
      means[count + p] = means[p] + swing;
      means[p] -= swing;
    }
    count *= 2;
  }
  let sum = 0;
  if (swing === 0) {
    for (const mean of means) sum += qFunction(mean / noiseStd);
    return sum / means.length;
  }
  // Midpoint rule over half a turn: the integrand is smooth and periodic, so it converges fast.
  for (let i = 0; i < PHASES; i++) {
    const shift = swing * Math.cos((Math.PI * (i + 0.5)) / PHASES);
    for (const mean of means) sum += qFunction((mean + shift) / noiseStd);
  }
  return sum / means.length / PHASES;
}

/** Decorrelator, closed form: Q(A_k / (sigma sqrt([R^-1]_kk))). Independent of the other amplitudes. */
export function berDecorrelator(r: Matrix, amplitude: number, sigma: number, k: number): number {
  return qFunction(amplitude / (sigma * Math.sqrt(at(inverse(r), k, k))));
}
