import { at, zeros, type Matrix } from './matrix';

/**
 * One bit interval of user 1 when the others are late by a whole number of chips.
 *
 * A user late by d chips puts the last d chips of its previous bit, then the
 * first N - d chips of its current one, inside the interval of user 1. The two
 * bits are independent, so the link is equivalent to a synchronous one with one
 * more user per delayed user ("one-shot" model). Columns 0..K-1 are the current
 * bits, the previous bits of the delayed users follow in order. These columns
 * no longer have unit norm, and only the decisions for user 1 are meaningful.
 */
export function delayCodes(
  s: Matrix,
  delaysChips: readonly number[],
): { s: Matrix; userOf: number[] } {
  const { rows: nChips, cols: nUsers } = s;
  const late = delaysChips.flatMap((d, k) => (d > 0 ? [k] : []));
  const userOf = [...Array(nUsers).keys(), ...late];
  const out = zeros(nChips, userOf.length);
  userOf.forEach((k, column) => {
    const d = delaysChips[k] ?? 0;
    const previous = column >= nUsers;
    for (let i = previous ? 0 : d; i < (previous ? d : nChips); i++) {
      out.data[i * out.cols + column] = at(s, previous ? nChips - d + i : i - d, k);
    }
  });
  return { s: out, userOf };
}

/** Largest share of user `other` that can leak into the matched filter of `user`, over its bit pairs. */
export function worstLeak(s: Matrix, user: number, other: number, delayChips: number): number {
  const n = s.rows;
  let previous = 0;
  let current = 0;
  for (let i = 0; i < n; i++) {
    const chip = at(s, i, user);
    if (i < delayChips) previous += Math.sign(chip * at(s, n - delayChips + i, other));
    else current += Math.sign(chip * at(s, i - delayChips, other));
  }
  return (Math.abs(previous) + Math.abs(current)) / n;
}
