import { correlationMatrix, GOLD_LENGTH, goldCodes, randomCodes, walshCodes } from './codes';
import { delayCodes } from './delays';
import type { Jammer } from './jammer';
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
  message: 5,
  noise: 1000,
} as const;

/** Everything that defines the link, except the noise level. */
export interface LinkConfig {
  family: CodeFamily;
  nChips: number;
  /** Received amplitude of each user in dB, relative to user 1 (index 0). */
  amplitudesDb: number[];
  seed: number;
  /** How late every user but user 1 is, in chips. */
  delayChips?: number;
  /** Mean power of a narrowband jammer relative to user 1, in dB, before despreading. */
  jammerDb?: number;
  /** Jammer frequency in cycles per bit. */
  jammerFrequency?: number;
}

export interface Link {
  /** N x K spreading matrix S. */
  s: Matrix;
  /** K x K correlation matrix R = S^T S. */
  r: Matrix;
  /** Diagonal of A. */
  amplitudes: number[];
  jammer: Jammer | null;
}

/**
 * Walsh codes with codes 0 and 1 moved last. Code 0 (all ones) does not spread at
 * all and code 1 (+-+-...) is a square wave, whose energy sits on a few lines.
 */
function spreadingWalshCodes(nChips: number, nUsers: number): Matrix {
  if (nUsers > nChips) throw new RangeError('At most N orthogonal codes of length N exist');
  const all = walshCodes(nChips, nChips);
  const s = zeros(nChips, nUsers);
  for (let i = 0; i < nChips; i++) {
    for (let k = 0; k < nUsers; k++) s.data[i * nUsers + k] = at(all, i, (k + 2) % nChips);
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
  let amplitudes = config.amplitudesDb.map((db) => 10 ** (db / 20));
  const delay = config.delayChips ?? 0;
  if (delay > 0) {
    const late = delayCodes(
      s,
      amplitudes.map((_, k) => (k === 0 ? 0 : delay)),
    );
    s = late.s;
    amplitudes = late.userOf.map((k) => amplitudes[k]);
  }
  const jammer =
    config.jammerDb === undefined
      ? null
      : {
          power: (amplitudes[0] ** 2 / s.rows) * 10 ** (config.jammerDb / 10),
          frequency: config.jammerFrequency ?? 0,
        };
  return { s, r: correlationMatrix(s), amplitudes, jammer };
}
