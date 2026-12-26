/** ln n! minus Stirling's formula  ln(2 pi n)/2 + n ln n - n. */
function stirlingError(n: number): number {
  if (n < 16) {
    let factorial = 1;
    for (let i = 2; i <= n; i++) factorial *= i;
    return Math.log(factorial) - (0.5 * Math.log(2 * Math.PI * n) + n * Math.log(n) - n);
  }
  const n2 = n * n;
  return (1 / 12 - (1 / 360 - (1 / 1260 - (1 / 1680 - 1 / 1188 / n2) / n2) / n2) / n2) / n;
}

/** x ln(x / mean) + mean - x, without the cancellation of the direct formula when x is near mean. */
function deviancePart(x: number, mean: number): number {
  const difference = x - mean;
  if (Math.abs(difference) >= 0.1 * (x + mean)) return x * Math.log(x / mean) - difference;
  const v = difference / (x + mean);
  let sum = difference * v;
  let term = 2 * x * v;
  for (let j = 1; ; j++) {
    term *= v * v;
    const next = sum + term / (2 * j + 1);
    if (next === sum) return sum;
    sum = next;
  }
}

/** P(X = x) for X binomial(n, p), 0 < p < 1, in Loader's saddle-point form: accurate for any n. */
export function binomialPmf(x: number, n: number, p: number): number {
  if (x < 0 || x > n) return 0;
  if (x === 0) return Math.exp(n * Math.log1p(-p));
  if (x === n) return Math.exp(n * Math.log(p));
  const exponent =
    stirlingError(n) -
    stirlingError(x) -
    stirlingError(n - x) -
    deviancePart(x, n * p) -
    deviancePart(n - x, n * (1 - p));
  return Math.exp(exponent) * Math.sqrt(n / (2 * Math.PI * x * (n - x)));
}

/** Sum of P(X = i) from x away from the mean, in the direction of `step`. */
function outerSum(x: number, n: number, p: number, step: -1 | 1): number {
  let term = binomialPmf(x, n, p);
  let sum = term;
  const odds = p / (1 - p);
  for (let i = x; term > sum * 1e-17; i += step) {
    term *= step === 1 ? ((n - i) / (i + 1)) * odds : i / (n - i + 1) / odds;
    sum += term;
  }
  return Math.min(1, sum);
}

export interface Tails {
  /** P(X <= errors) */
  lower: number;
  /** P(X >= errors) */
  upper: number;
}

/** Exact tail probabilities of the error count when the true error rate is p. */
export function binomialTails(errors: number, trials: number, p: number): Tails {
  if (errors > trials * p) {
    return {
      upper: outerSum(errors, trials, p, 1),
      lower: errors === trials ? 1 : 1 - outerSum(errors + 1, trials, p, 1),
    };
  }
  return {
    lower: outerSum(errors, trials, p, -1),
    upper: errors === 0 ? 1 : 1 - outerSum(errors - 1, trials, p, -1),
  };
}

/**
 * Fisher's combination: the probability that the product of as many uniform
 * numbers is at most the product of these. With x = -sum ln p it is
 * e^-x (1 + x + ... + x^(k-1)/(k-1)!).
 */
export function combineFisher(pValues: readonly number[]): number {
  let x = 0;
  for (const p of pValues) x -= Math.log(Math.max(p, Number.MIN_VALUE));
  let term = Math.exp(-x);
  let sum = term;
  for (let j = 1; j < pValues.length; j++) {
    term *= x / j;
    sum += term;
  }
  return Math.min(1, sum);
}
