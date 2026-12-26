import { zeros, type Matrix } from './matrix';
import type { Rng } from './rng';

/**
 * Spreading codes. Every function returns S, the N x K matrix whose column k is
 * s_k, the unit-norm code of user k: chips are +-1/sqrt(N).
 */

export const GOLD_LENGTH = 31;
export const GOLD_FAMILY_SIZE = 33;

function fromChips(nChips: number, nUsers: number, chip: (i: number, k: number) => number): Matrix {
  const s = zeros(nChips, nUsers);
  const scale = 1 / Math.sqrt(nChips);
  for (let i = 0; i < nChips; i++) {
    for (let k = 0; k < nUsers; k++) s.data[i * nUsers + k] = chip(i, k) * scale;
  }
  return s;
}

/** Walsh-Hadamard codes: chip i of code k is (-1)^(number of ones in i AND k). */
export function walshCodes(nChips: number, nUsers: number): Matrix {
  if (nChips < 1 || (nChips & (nChips - 1)) !== 0) {
    throw new RangeError('Walsh codes need N to be a power of two');
  }
  if (nUsers > nChips) throw new RangeError('At most N orthogonal codes of length N exist');
  return fromChips(nChips, nUsers, (i, k) => {
    let common = i & k;
    let sign = 1;
    while (common !== 0) {
      common &= common - 1;
      sign = -sign;
    }
    return sign;
  });
}

/**
 * One period of a length-31 m-sequence, bits in {0, 1}. The register holds the
 * last five output bits, newest in bit 0, and starts from all ones. `feedback`
 * selects the delayed bits to add: bit t-1 stands for the term x^t.
 */
function mSequence31(feedback: number): number[] {
  const out = [1, 1, 1, 1, 1];
  let register = 0b11111;
  while (out.length < GOLD_LENGTH) {
    let bit = 0;
    for (let taps = register & feedback; taps !== 0; taps >>>= 1) bit ^= taps & 1;
    out.push(bit);
    register = ((register << 1) | bit) & 0b11111;
  }
  return out;
}

/**
 * Gold codes of length 31 from the preferred pair x^5+x^2+1 (u) and
 * x^5+x^4+x^3+x^2+1 (v). Family order: u, v, then u + (v delayed by s chips)
 * for s = 0..30. Bit 0 maps to chip +1.
 */
export function goldCodes(nUsers: number): Matrix {
  if (nUsers > GOLD_FAMILY_SIZE) throw new RangeError('The length-31 Gold family has 33 codes');
  const u = mSequence31(0b10010);
  const v = mSequence31(0b11110);
  return fromChips(GOLD_LENGTH, nUsers, (i, k) => {
    let bit: number;
    if (k === 0) bit = u[i];
    else if (k === 1) bit = v[i];
    else bit = u[i] ^ v[(i - (k - 2) + GOLD_LENGTH) % GOLD_LENGTH];
    return 1 - 2 * bit;
  });
}

/** Random codes, drawn user by user: adding a user keeps the existing codes. */
export function randomCodes(nChips: number, nUsers: number, rng: Rng): Matrix {
  const s = zeros(nChips, nUsers);
  const scale = 1 / Math.sqrt(nChips);
  for (let k = 0; k < nUsers; k++) {
    for (let i = 0; i < nChips; i++) s.data[i * nUsers + k] = rng.bit() * scale;
  }
  return s;
}

/** R = S^T S, the K x K matrix of code correlations rho_jk. */
export function correlationMatrix(s: Matrix): Matrix {
  const { rows: nChips, cols: nUsers } = s;
  const r = zeros(nUsers, nUsers);
  for (let j = 0; j < nUsers; j++) {
    for (let k = j; k < nUsers; k++) {
      let rho = 0;
      // Chips are +-1/sqrt(N), or 0 where a delayed user is silent: counting signs keeps R exact.
      for (let i = 0; i < nChips; i++) {
        rho += Math.sign(s.data[i * nUsers + j] * s.data[i * nUsers + k]);
      }
      r.data[j * nUsers + k] = r.data[k * nUsers + j] = rho / nChips;
    }
  }
  return r;
}
