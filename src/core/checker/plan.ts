import { Z_95 } from '../stats';
import type { Law } from './scenarios';

/** How long one point must be simulated to reach a precision. */
export interface PlannedPoint {
  ebN0Db: number;
  /** Exact error rate, from theory. */
  rate: number;
  /** Errors to expect in that many bits. */
  errors: number;
  bits: number;
}

/**
 * Bits needed for the estimate to fall within ±precision of the true rate, as a
 * fraction of it, 95 times in 100. The count has mean np and variance
 * np(1 − p) times the spread; its distribution is taken as normal, which is
 * good from about ten errors up.
 */
export function planPoint({ curve, spread }: Law, ebN0Db: number, precision: number): PlannedPoint {
  const rate = curve(ebN0Db);
  const factor = Math.max(1, spread?.(ebN0Db) ?? 1);
  const bits = Math.ceil((factor * (1 - rate) * (Z_95 / precision) ** 2) / rate);
  return { ebN0Db, rate, errors: bits * rate, bits };
}
