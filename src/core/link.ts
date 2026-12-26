import { correlationMatrix, GOLD_LENGTH, goldCodes, randomCodes, walshCodes } from './codes';
import { at, zeros, type Matrix } from './matrix';
import { Rng } from './rng';

export type CodeFamily = 'walsh' | 'gold' | 'random';

export const MAX_USERS = 16;

/** Independent random streams derived from the one seed the user sees. */
export const STREAM = {
  codes: 0,
  display: 1,
  training: 2,
  weights: 3,
  constellation: 4,
  noise: 1000,
} as const;

/** Everything that defines the link, except the noise level. */
export interface LinkConfig {
  family: CodeFamily;
  nChips: number;
  /** Received amplitude of each user in dB, relative to user 1 (index 0). */
  amplitudesDb: number[];
  seed: number;
}

export interface Link {
  /** N x K spreading matrix S. */
  s: Matrix;
  /** K x K correlation matrix R = S^T S. */
  r: Matrix;
  /** Diagonal of A. */
  amplitudes: number[];
}

/**
 * Walsh codes with the all-ones code moved last: it does not spread at all, so
 * user k gets code k + 1 and only a full band uses code 0.
 */
function spreadingWalshCodes(nChips: number, nUsers: number): Matrix {
  if (nUsers > nChips) throw new RangeError('At most N orthogonal codes of length N exist');
  const all = walshCodes(nChips, nChips);
  const s = zeros(nChips, nUsers);
  for (let i = 0; i < nChips; i++) {
    for (let k = 0; k < nUsers; k++) s.data[i * nUsers + k] = at(all, i, (k + 1) % nChips);
  }
  return s;
}

export function buildLink(config: LinkConfig): Link {
  const nUsers = config.amplitudesDb.length;
  let s: Matrix;
  if (config.family === 'walsh') s = spreadingWalshCodes(config.nChips, nUsers);
  else if (config.family === 'gold') {
    if (config.nChips !== GOLD_LENGTH) throw new RangeError('Gold codes here have length 31');
    s = goldCodes(nUsers);
  } else s = randomCodes(config.nChips, nUsers, new Rng(config.seed, STREAM.codes));
  return {
    s,
    r: correlationMatrix(s),
    amplitudes: config.amplitudesDb.map((db) => 10 ** (db / 20)),
  };
}
