/**
 * The C/A codes of GPS: Gold codes of length 1023, one per satellite, sent at
 * 1.023 million chips per second. Generators and taps from IS-GPS-200.
 */

export const CODE_LENGTH = 1023;
export const CHIP_RATE_HZ = 1.023e6;
export const L1_HZ = 1575.42e6;
export const SATELLITES = 32;

type Taps = readonly [number, number];

/** Stages of G2 added to form the code of PRN 1 to 32. */
const G2_TAPS: readonly Taps[] = [
  [2, 6], [3, 7], [4, 8], [5, 9], [1, 9], [2, 10], [1, 8], [2, 9],
  [3, 10], [2, 3], [3, 4], [5, 6], [6, 7], [7, 8], [8, 9], [9, 10],
  [1, 4], [2, 5], [3, 6], [4, 7], [5, 8], [6, 9], [1, 3], [4, 6],
  [5, 7], [6, 8], [7, 9], [8, 10], [1, 6], [2, 7], [3, 8], [4, 9],
]; // prettier-ignore

/** Pairs that no GPS satellite uses: codes of the same family, to see what chance alone gives. */
const UNUSED_TAPS: readonly Taps[] = [
  [1, 2], [1, 5], [1, 10], [2, 4], [3, 5], [3, 9], [4, 5], [6, 10], [7, 10],
]; // prettier-ignore

/** One period in chips +-1: bit 0 is +1. */
function generate([a, b]: Taps): Int8Array {
  const g1 = new Uint8Array(11).fill(1); // stage 1 is g1[1]
  const g2 = new Uint8Array(11).fill(1);
  const chips = new Int8Array(CODE_LENGTH);
  for (let i = 0; i < CODE_LENGTH; i++) {
    chips[i] = 1 - 2 * (g1[10] ^ g2[a] ^ g2[b]);
    const next1 = g1[3] ^ g1[10];
    const next2 = g2[2] ^ g2[3] ^ g2[6] ^ g2[8] ^ g2[9] ^ g2[10];
    g1.copyWithin(2, 1, 10);
    g2.copyWithin(2, 1, 10);
    g1[1] = next1;
    g2[1] = next2;
  }
  return chips;
}

export function caCode(prn: number): Int8Array {
  const taps = G2_TAPS[prn - 1];
  if (!taps) throw new RangeError('PRN goes from 1 to 32');
  return generate(taps);
}

export function unusedCodes(): Int8Array[] {
  return UNUSED_TAPS.map(generate);
}
