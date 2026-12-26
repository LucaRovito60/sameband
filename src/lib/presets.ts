import type { LinkConfig } from '../core/link';

/**
 * The verified test case: 4 users, random codes with N = 15, user 4 is 20 dB
 * above user 1. The seed was picked because its codes have the same correlation
 * matrix as the Python reference case (up to the sign of each code, which does
 * not change any error rate), so theory gives the same numbers in both.
 */
export const NEAR_FAR: LinkConfig = {
  family: 'random',
  nChips: 15,
  amplitudesDb: [0, 6, 12, 20],
  seed: 2124,
};
