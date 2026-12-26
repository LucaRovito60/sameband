import { wilsonInterval, Z_95, type Interval } from '../stats';
import { binomialTails, combineFisher, type Tails } from './binomial';
import {
  knownCauses,
  shiftLaw,
  theoryLaw,
  type Cause,
  type Curve,
  type Law,
  type Scenario,
} from './scenarios';

/** One simulated point: what was counted, not a rate. */
export interface Point {
  ebN0Db: number;
  errors: number;
  bits: number;
}

/** Chance of rejecting a correct simulation, for the whole curve. */
export const FALSE_ALARM = 0.01;
/** A point with fewer errors that agrees with theory proves little. */
export const FEW_ERRORS = 10;
/** Agreement counts as a real check only if an offset this large would have been noticed. */
export const RESOLUTION_DB = 1;
export const MAX_OFFSET_DB = 25;

export interface CheckedPoint extends Point {
  rate: number;
  /** 95% Wilson interval of the measured rate. */
  interval: Interval;
  expected: number;
  /** Two-sided exact binomial p-value of this point alone. */
  p: number;
  verdict: 'compatible' | 'incompatible' | 'few-errors';
}

export interface Offset extends Interval {
  /** Horizontal distance from theory, positive when the simulation needs more Eb/N0. */
  db: number;
  /** p-value of the theory moved by this offset: small when no single offset fits. */
  p: number;
  fits: boolean;
}

export interface CheckedCause extends Cause {
  p: number;
  compatible: boolean;
}

export interface Diagnosis {
  verdict: 'compatible' | 'weak' | 'incompatible';
  /** p-value of the whole curve. */
  p: number;
  points: CheckedPoint[];
  /** Null when the data do not bound it on both sides. */
  offset: Offset | null;
  causes: CheckedCause[];
  theory: Curve;
}

/** Keeps a rate inside (0, 1), where the binomial formulas hold. */
const safeRate = (p: number) => Math.min(1 - 1e-12, Math.max(1e-300, p));

const twoSided = ({ lower, upper }: Tails) => Math.min(1, 2 * Math.min(lower, upper));

/**
 * p-value of a whole curve. Two looks at the data, each with half of the risk:
 * the worst single point (Bonferroni over the points), and a small deviation in
 * the same direction everywhere (Fisher's combination of one-sided p-values).
 *
 * Every step can only overstate p, so a correct simulation is rejected with
 * probability at most equal to the level. This also holds when each point stops
 * at a chosen number of errors: the upper tail is then the same number, and the
 * lower tail of the binomial is larger than the one of the stopped count.
 */
export function curvePValue(tails: readonly Tails[]): number {
  const worst = tails.length * Math.min(...tails.map(twoSided));
  const drift =
    2 *
    Math.min(combineFisher(tails.map((t) => t.upper)), combineFisher(tails.map((t) => t.lower)));
  return Math.min(1, 2 * Math.min(worst, drift));
}

/**
 * Tails of every point against a curve. When errors come in groups, the counts
 * are worth fewer independent bits: both are divided by the extra variance, and
 * rounded towards agreement.
 */
export const tailsAgainst = (points: readonly Point[], { curve, spread }: Law): Tails[] =>
  points.map(({ ebN0Db, errors, bits }) => {
    const p = safeRate(curve(ebN0Db));
    const factor = spread ? spread(ebN0Db) : 1;
    if (!(factor > 1)) return binomialTails(errors, bits, p);
    const trials = Math.ceil(bits / factor);
    return {
      lower: binomialTails(Math.min(trials, Math.ceil(errors / factor)), trials, p).lower,
      upper: binomialTails(Math.floor(errors / factor), trials, p).upper,
    };
  });

/**
 * Minus twice the log-likelihood ratio between the measured rates and a curve,
 * each point divided by the extra variance of its count.
 */
function deviance(points: readonly Point[], { curve, spread }: Law): number {
  let sum = 0;
  for (const { ebN0Db, errors, bits } of points) {
    const p = safeRate(curve(ebN0Db));
    const weight = 1 / Math.max(1, spread?.(ebN0Db) ?? 1);
    if (errors > 0) sum += weight * errors * Math.log(errors / (bits * p));
    if (errors < bits) {
      sum += weight * (bits - errors) * Math.log((bits - errors) / (bits * (1 - p)));
    }
  }
  return 2 * sum;
}

const GRID_DB = 0.25;
/** 95% quantile of chi-square with one degree of freedom. */
const CHI2_95 = 3.841;

/** Maximum-likelihood offset with its 95% likelihood interval. */
function estimateOffset(points: readonly Point[], theory: Law): Offset | null {
  const cost = (shift: number) => deviance(points, shiftLaw(theory, shift));
  const steps = MAX_OFFSET_DB / GRID_DB;
  let start = 0;
  let least = cost(0);
  for (let i = -steps; i <= steps; i++) {
    const c = cost(i * GRID_DB);
    if (c < least) [least, start] = [c, i * GRID_DB];
  }
  // Golden-section search between the neighbours of the best grid point.
  const ratio = (Math.sqrt(5) - 1) / 2;
  let a = start - GRID_DB;
  let b = start + GRID_DB;
  while (b - a > 1e-4) {
    const left = b - ratio * (b - a);
    const right = a + ratio * (b - a);
    if (cost(left) < cost(right)) b = right;
    else a = left;
  }
  const db = (a + b) / 2;
  const limit = Math.min(least, cost(db)) + CHI2_95;

  const edge = (direction: -1 | 1): number | null => {
    let outside = db + direction * GRID_DB;
    while (cost(outside) < limit) {
      outside += direction * GRID_DB;
      if (Math.abs(outside) > MAX_OFFSET_DB + 1) return null;
    }
    let inside = outside - direction * GRID_DB;
    while (Math.abs(outside - inside) > 1e-4) {
      const middle = (inside + outside) / 2;
      if (cost(middle) < limit) inside = middle;
      else outside = middle;
    }
    return inside;
  };
  const low = edge(-1);
  const high = edge(1);
  if (low === null || high === null) return null;
  const p = curvePValue(tailsAgainst(points, shiftLaw(theory, db)));
  return { db, low, high, p, fits: p >= FALSE_ALARM };
}

export function diagnose(points: readonly Point[], scenario: Scenario): Diagnosis {
  if (points.length === 0) throw new RangeError('There are no points to check');
  const theory = theoryLaw(scenario);
  const tails = tailsAgainst(points, theory);
  const p = curvePValue(tails);
  const checked = points.map((point, i): CheckedPoint => {
    const alone = twoSided(tails[i]);
    // The same correction as in the curve: a rejected point always rejects the curve.
    const rejected = 2 * points.length * alone < FALSE_ALARM;
    const factor = Math.max(1, theory.spread?.(point.ebN0Db) ?? 1);
    return {
      ...point,
      rate: point.errors / point.bits,
      interval: wilsonInterval(point.errors / factor, point.bits / factor, Z_95),
      expected: theory.curve(point.ebN0Db),
      p: alone,
      verdict: rejected ? 'incompatible' : point.errors < FEW_ERRORS ? 'few-errors' : 'compatible',
    };
  });
  const offset = estimateOffset(points, theory);
  const sharp = offset && offset.low > -RESOLUTION_DB && offset.high < RESOLUTION_DB;
  return {
    verdict: p < FALSE_ALARM ? 'incompatible' : sharp ? 'compatible' : 'weak',
    p,
    points: checked,
    offset,
    causes: knownCauses(scenario, theory).map((cause) => {
      const causeP = curvePValue(tailsAgainst(points, cause));
      return { ...cause, p: causeP, compatible: causeP >= FALSE_ALARM };
    }),
    theory: theory.curve,
  };
}
